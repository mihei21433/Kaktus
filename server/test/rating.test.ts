/** Рейтинг шагов: места, неделя, скрытие, ручной ввод, выключение. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { addDays, todayIn } from '../src/lib/time.js';
import { weekStart } from '../src/rating.js';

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

describe('Рейтинг шагов', () => {
  let mod: { accessToken: string; userId: string };
  let streamId: string;
  const people: Record<string, { accessToken: string; userId: string; mid: string }> = {};
  const monday = weekStart(today);

  it('неделя начинается с понедельника', () => {
    assert.equal(weekStart('2026-12-01'), '2026-11-30'); // вторник → понедельник
    assert.equal(weekStart('2026-11-30'), '2026-11-30');
    assert.equal(weekStart('2026-12-06'), '2026-11-30'); // воскресенье
  });

  it('подготовка: поток и четыре участника с шагами', async () => {
    mod = await login('+77160000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [mod.userId]);
    const s = await call('POST', '/v1/mod/streams', mod.accessToken, { name: 'Поток', requireApproval: false, startDate: addDays(today, -20) });
    streamId = s.body.id;
    const who: [string, string, string, string][] = [
      ['anna', '+77160000001', 'Анна', 'Иванова'],
      ['boris', '+77160000002', 'Борис', 'Петров'],
      ['vera', '+77160000003', 'Вера', 'Смирнова'],
      ['gleb', '+77160000004', 'Глеб', 'Орлов'],
    ];
    for (const [key, phone, first, last] of who) {
      const u = await login(phone);
      await call('POST', '/v1/me/consent', u.accessToken, { version: 'v1' });
      await call('POST', '/v1/me/join', u.accessToken, { code: s.body.code });
      await db.query('update users set first_name = $2, last_name = $3, name = $4 where id = $1', [u.userId, first, last, `${first} ${last}`]);
      const [m] = await db.query<{ id: string }>('select id from memberships where user_id = $1', [u.userId]);
      people[key] = { ...u, mid: m.id };
    }
    const put = (k: string, date: string, count: number, source = 'health_connect') =>
      db.query('insert into steps (membership_id, date, count, source) values ($1, $2, $3, $4)', [people[k].mid, date, count, source]);
    // эта неделя (сегодня точно в ней)
    await put('anna', today, 12000);
    await put('boris', today, 9000);
    await put('vera', today, 9000, 'manual');
    // прошлая неделя
    await put('gleb', addDays(monday, -3), 30000);
    await put('anna', addDays(monday, -1), 1000);
  });

  it('места, ничья, «вручную», сколько до следующего места', async () => {
    const r = await call('GET', '/v1/me/rating', people.boris.accessToken);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(
      r.body.rows.map((x: J) => [x.rank, x.name, x.total, x.manual]),
      [
        [1, 'Анна И.', 12000, false],
        [2, 'Борис П.', 9000, false],
        [2, 'Вера С.', 9000, true],
      ],
    );
    assert.equal(r.body.me.rank, 2);
    assert.equal(r.body.me.toNext, 3001);
    assert.equal(r.body.participants, 4);
    assert.equal(r.body.week.from, monday);
    // у Глеба на этой неделе шагов нет — он не в списке, «me» пустой
    assert.equal((await call('GET', '/v1/me/rating', people.gleb.accessToken)).body.me, null);
    const prev = await call('GET', '/v1/me/rating?week=previous', people.gleb.accessToken);
    assert.deepEqual(prev.body.rows.map((x: J) => [x.rank, x.name, x.avgPerDay]), [[1, 'Глеб О.', 4286], [2, 'Анна И.', 143]]);
    // в ответе нет телефонов и полных фамилий
    assert.ok(!JSON.stringify(r.body).includes('+7716') && !JSON.stringify(r.body).includes('Иванова'));
  });

  it('скрыть себя: другие не видят, места пересчитываются, сам видит себя', async () => {
    assert.deepEqual((await call('PUT', '/v1/me/rating-visibility', people.anna.accessToken, { hidden: true })).body, { hidden: true });
    const forBoris = (await call('GET', '/v1/me/rating', people.boris.accessToken)).body;
    assert.deepEqual(forBoris.rows.map((x: J) => [x.rank, x.name]), [[1, 'Борис П.'], [1, 'Вера С.']]);
    const forAnna = (await call('GET', '/v1/me/rating', people.anna.accessToken)).body;
    assert.equal(forAnna.me.rank, 1);
    assert.equal(forAnna.hidden, true);
    // команда видит рейтинг потока
    const team = await call('GET', `/v1/mod/streams/${streamId}/rating`, mod.accessToken);
    assert.equal(team.status, 200);
    await call('PUT', '/v1/me/rating-visibility', people.anna.accessToken, { hidden: false });
  });

  it('модератор выключает рейтинг', async () => {
    assert.equal((await call('PATCH', `/v1/mod/streams/${streamId}`, mod.accessToken, { modules: { rating: false } })).status, 200);
    assert.equal((await call('GET', '/v1/me/rating', people.boris.accessToken)).status, 403);
    const st = (await call('GET', '/v1/me/state', people.boris.accessToken)).body;
    assert.equal(st.membership.stream.modules.rating, false);
    await call('PATCH', `/v1/mod/streams/${streamId}`, mod.accessToken, { modules: { rating: true } });
    assert.equal((await call('GET', '/v1/me/rating', people.boris.accessToken)).status, 200);
  });
});
