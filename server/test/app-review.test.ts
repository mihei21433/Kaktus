/** Вход для проверки Apple: владелец готовит отдельный поток, участника и координатора с кодами входа. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const cfg = loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true' });

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  db = await openDb({ url });
  if (url) await db.query('drop schema public cascade; create schema public');
  await migrate(db);
  app = await buildApp(db, cfg, { logger: false, messenger: { sendSms: async () => {}, sendEmail: async () => {} }, push: { notifyUser: async () => {} } });
});
after(async () => {
  await app.close();
  await db.close();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await app.inject({ method: method as 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload: body as string });
  let j: J = {};
  try {
    j = res.json();
  } catch {}
  return { status: res.statusCode, body: j };
}
async function login(target: string) {
  const r = await call('POST', '/v1/auth/request-code', undefined, { channel: 'sms', target });
  return (await call('POST', '/v1/auth/verify', undefined, { channel: 'sms', target, code: r.body.devCode })).body as { accessToken: string; userId: string };
}
const codeLogin = async (code: string) => (await call('POST', '/v1/auth/code-login', undefined, { code })).body as { accessToken: string };

describe('Вход для проверки Apple', () => {
  let owner: { accessToken: string; userId: string };
  let trainer: { accessToken: string; userId: string };
  let first: J;

  it('только владелец', async () => {
    owner = await login('+77200000000');
    trainer = await login('+77200000001');
    await db.query(`update users set is_moderator = true, platform_role = 'owner' where id = $1`, [owner.userId]);
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    assert.equal((await call('POST', '/v1/mod/app-review', trainer.accessToken, { consentVersion: 'v1' })).status, 403);
  });

  it('поток, участник и координатор с примерами данных', async () => {
    const r = await call('POST', '/v1/mod/app-review', owner.accessToken, { consentVersion: 'v1' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    first = r.body;
    assert.equal(first.streamName, 'Проверка Apple');

    const p = await codeLogin(first.participantCode);
    const st = (await call('GET', '/v1/me/state', p.accessToken)).body;
    assert.equal(st.membership.status, 'approved');
    assert.equal(st.membership.stream.id, first.streamId);
    assert.ok(Object.keys(st.steps).length >= 7);
    assert.ok(st.goals.some((g: J) => g.result));
    assert.ok(Object.values(st.membership.stream.modules).every(Boolean));

    const t = await codeLogin(first.teamCode);
    const streams = (await call('GET', '/v1/mod/streams', t.accessToken)).body;
    const list = Array.isArray(streams) ? streams : streams.streams;
    assert.deepEqual(list.map((s: J) => s.id), [first.streamId], 'координатор видит только поток проверки');
    const members = (await call('GET', `/v1/mod/streams/${first.streamId}/members`, t.accessToken)).body;
    assert.equal((Array.isArray(members) ? members : members.members).length, 2);
  });

  it('повторно — тот же поток, новые коды, старые не работают', async () => {
    const r = (await call('POST', '/v1/mod/app-review', owner.accessToken, { consentVersion: 'v1' })).body;
    assert.equal(r.streamId, first.streamId);
    assert.notEqual(r.participantCode, first.participantCode);
    assert.equal((await call('POST', '/v1/auth/code-login', undefined, { code: first.teamCode })).status, 401);
    assert.ok((await codeLogin(r.teamCode)).accessToken);
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from streams where name = 'Проверка Apple'`);
    assert.equal(n, 1);
  });
});
