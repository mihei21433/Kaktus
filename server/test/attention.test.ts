/** Помощник команды: «Кому написать сегодня». */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { addDays, todayIn } from '../src/lib/time.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const pushes: { userId: string; title: string; data: unknown }[] = [];
const today = todayIn('Asia/Almaty');

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  db = await openDb({ url });
  if (url) await db.query('drop schema public cascade; create schema public');
  await migrate(db);
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true' }), {
    logger: false,
    messenger: { sendSms: async () => {}, sendEmail: async () => {} },
    push: { notifyUser: async (userId: string, title: string, _body: string, data?: unknown) => void pushes.push({ userId, title, data }) },
  });
});
after(async () => {
  await app.close();
  await db.close();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await app.inject({ method: method as 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload: body as string });
  let json: J = {};
  try {
    json = res.json();
  } catch {}
  return { status: res.statusCode, body: json };
}
async function login(target: string) {
  const r = await call('POST', '/v1/auth/request-code', undefined, { channel: 'sms', target });
  return (await call('POST', '/v1/auth/verify', undefined, { channel: 'sms', target, code: r.body.devCode })).body as { accessToken: string; userId: string };
}

describe('Кому написать сегодня', () => {
  let mod: { accessToken: string; userId: string };
  let streamId: string;
  const ms: Record<string, string> = {};

  it('подготовка: поток и трое участников, вступивших 10 дней назад', async () => {
    mod = await login('+77110000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [mod.userId]);
    const s = await call('POST', '/v1/mod/streams', mod.accessToken, { name: 'Поток', requireApproval: false });
    streamId = s.body.id;
    for (const [key, phone, name] of [['quiet', '+77110000001', 'Тихая'], ['steps', '+77110000002', 'Шаги'], ['star', '+77110000003', 'Звезда']]) {
      const u = await login(phone);
      await call('POST', '/v1/me/consent', u.accessToken, { version: 'v1' });
      await call('POST', '/v1/me/join', u.accessToken, { code: s.body.code });
      await db.query('update users set name = $2 where id = $1', [u.userId, name]);
      const [m] = await db.query<{ id: string }>('select id from memberships where user_id = $1', [u.userId]);
      ms[key] = m.id;
      await db.query(`update memberships set decided_at = now() - interval '10 days', requested_at = now() - interval '10 days' where id = $1`, [m.id]);
    }
    // «Шаги»: заявления каждый день, шаги ниже порога три дня подряд
    // «Звезда»: всё каждый день — 9 дней подряд
    for (let i = 1; i <= 9; i++) {
      const d = addDays(today, -i);
      for (const k of ['steps', 'star']) await db.query('insert into statements (membership_id, date, text) values ($1, $2, $3)', [ms[k], d, 'Заявление']);
      await db.query('insert into steps (membership_id, date, count) values ($1, $2, $3)', [ms.steps, d, i <= 3 ? 2000 : 12000]);
      await db.query('insert into steps (membership_id, date, count) values ($1, $2, $3)', [ms.star, d, 12000]);
    }
  });

  it('правила: молчание, шаги ниже порога, анализы, обязательная цель, похвала', async () => {
    const goals = await call('GET', `/v1/mod/streams/${streamId}/goals`, mod.accessToken);
    const g = goals.body.goals[0];
    assert.equal((await call('PATCH', `/v1/mod/stream-goals/${g.id}`, mod.accessToken, { required: true })).status, 200);
    await db.query(`update goals set result = 'Готово' where membership_id = $1`, [ms.star]);
    const m = await call('POST', `/v1/mod/streams/${streamId}/measurements`, mod.accessToken, { name: 'Старт', deadline: addDays(today, 1) });
    assert.equal(m.status, 200, JSON.stringify(m.body));
    await db.query('insert into measurement_results (measurement_id, membership_id) values ($1, $2)', [m.body.id, ms.star]);

    const r = await call('GET', '/v1/mod/attention', mod.accessToken);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const byName = (n: string) => r.body.items.find((i: J) => i.name === n);
    const quiet = byName('Тихая');
    assert.deepEqual(quiet.reasons.map((x: J) => x.kind), ['silent', 'analyses', 'goal']);
    assert.equal(quiet.reasons[0].text, 'ни одной отметки с начала потока');
    assert.equal(quiet.reasons[1].level, 'high');
    const steps = byName('Шаги');
    assert.deepEqual(steps.reasons.map((x: J) => x.kind), ['steps', 'analyses', 'goal']);
    assert.equal(steps.reasons[0].text, 'шагов меньше порога 3 дня подряд');
    assert.equal(r.body.items[0].name, 'Тихая');
    assert.equal(r.body.praise.length, 1);
    assert.match(r.body.praise[0].reasons[0].text, /^9 дней подряд/);
    // никаких значений анализов и индекса — только факт сдачи
    assert.ok(!JSON.stringify(r.body).includes('индекс'));
  });

  it('«связались» убирает участника из списка и показывает, кто написал; чужим — нет доступа', async () => {
    assert.equal((await call('POST', `/v1/mod/members/${ms.quiet}/contacted`, mod.accessToken)).status, 200);
    const r = await call('GET', `/v1/mod/attention?streamId=${streamId}`, mod.accessToken);
    assert.ok(!r.body.items.some((i: J) => i.membershipId === ms.quiet));
    assert.equal(r.body.contacted[0].membershipId, ms.quiet);
    assert.ok(r.body.contacted[0].contactedAt);

    const stranger = await login('+77110000009');
    await db.query('update users set is_moderator = true where id = $1', [stranger.userId]);
    assert.equal((await call('GET', '/v1/mod/attention', stranger.accessToken)).body.items.length, 0);
    assert.equal((await call('GET', `/v1/mod/attention?streamId=${streamId}`, stranger.accessToken)).status, 404);
    assert.equal((await call('POST', `/v1/mod/members/${ms.quiet}/contacted`, stranger.accessToken)).status, 404);
  });
});
