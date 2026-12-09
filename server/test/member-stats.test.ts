/** Цифры досье: «за 7 дней», день программы, дата вступления, длинная серия. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { addDays, todayIn } from '../src/lib/time.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const today = todayIn('Asia/Almaty');

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  db = await openDb({ url });
  if (url) await db.query('drop schema public cascade; create schema public');
  await migrate(db);
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true' }), {
    logger: false,
    messenger: { sendSms: async () => {}, sendEmail: async () => {} },
    push: { notifyUser: async () => {} },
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

describe('Досье: те же цифры, что у участника', () => {
  it('день программы, дата вступления, шаги за 7 дней и серия длиннее истории', async () => {
    const trainer = await login('+77062000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    const s = await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'Поток', requireApproval: false });
    const anna = await login('+77062000001');
    await call('POST', '/v1/me/consent', anna.accessToken, { version: 'v1' });
    assert.equal((await call('POST', '/v1/me/join', anna.accessToken, { code: s.body.code })).status, 200);
    const memberId = (await call('GET', `/v1/mod/streams/${s.body.id}/members`, trainer.accessToken)).body[0].id;

    // Поток идёт 30-й день, участница вступила 20 дней назад и все 20 дней отправляла шаги
    await db.query(`update streams set start_date = $2 where id = $1`, [s.body.id, addDays(today, -29)]);
    await db.query(`update memberships set decided_at = ($2::date)::timestamp + interval '12 hours' where id = $1`, [memberId, addDays(today, -19)]);
    for (let i = 0; i < 20; i++) {
      await db.query(`insert into steps (membership_id, date, count, source) values ($1, $2, $3, 'manual')`, [memberId, addDays(today, -i), i === 0 ? 100 : 1000 * i]);
    }

    const d = await call('GET', `/v1/mod/members/${memberId}`, trainer.accessToken);
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.equal(d.body.stats.streamDay, 30);
    assert.equal(d.body.stream.durationDays, 90);
    assert.equal(d.body.stats.joinedOn, addDays(today, -19));
    // Среднее за 7 полных дней до вчера: (1000+…+7000)/7, сегодняшние 100 шагов не входят
    assert.equal(d.body.stats.avgSteps, 4000);
    assert.equal(d.body.stats.streak, 20);

    const me = await call('GET', '/v1/me/state', anna.accessToken);
    assert.equal(me.body.membership.joinedOn, addDays(today, -19));
  });

  it('экран потока плитками: цифры по разделам видит вся команда, чужой — нет', async () => {
    const trainer = await login('+77062000010');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    const s = await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'Хаб', requireApproval: false });
    await call('POST', `/v1/mod/streams/${s.body.id}/team`, trainer.accessToken, { contact: '+77062000011' });
    const mod = await login('+77062000011');
    const anna = await login('+77062000012');
    await call('POST', '/v1/me/consent', anna.accessToken, { version: 'v1' });
    await call('POST', '/v1/me/join', anna.accessToken, { code: s.body.code });
    await call('PUT', `/v1/me/statements/${today}`, anna.accessToken, { text: 'Сегодня бегу 5 км', kind: 'text' });
    await db.query(`insert into calendar_events (stream_id, kind, title, start_date, end_date, time) values ($1, 'weekend', 'Weekend', $2, $2, '19:00')`, [s.body.id, addDays(today, 2)]);

    const h = await call('GET', `/v1/mod/streams/${s.body.id}/hub`, mod.accessToken);
    assert.equal(h.status, 200, JSON.stringify(h.body));
    assert.equal(h.body.myRole, 'moderator');
    assert.equal(h.body.members, 1);
    assert.equal(h.body.day, 1);
    assert.equal(h.body.statementsToday, 1);
    assert.equal(h.body.awaitingReply, 1);
    assert.equal(h.body.nextEvent.title, 'Weekend');
    assert.equal(h.body.nextEvent.today, false);
    assert.ok(h.body.goals > 0);
    assert.deepEqual(h.body.blogWeek, { posts: 0, authors: 0 });
    const outsider = await login('+77062000013');
    await db.query(`update users set is_moderator = true where id = $1`, [outsider.userId]);
    assert.notEqual((await call('GET', `/v1/mod/streams/${s.body.id}/hub`, outsider.accessToken)).status, 200);
  });
});
