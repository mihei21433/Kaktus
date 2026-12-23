/** Проверка нагрузки: только владелец; тестовые потоки скрыты и после проверки удаляются вместе с людьми. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { createStream } from '../src/streams.js';
import { cleanupLoadTest } from '../src/load-test.js';
import { FileStore } from '../src/files.js';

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

describe('Проверка нагрузки', () => {
  let owner: { accessToken: string; userId: string };
  let trainer: { accessToken: string; userId: string };
  const list = async (token: string) => {
    const r = (await call('GET', '/v1/mod/streams', token)).body;
    return (Array.isArray(r) ? r : r.streams) as J[];
  };

  it('только владелец', async () => {
    owner = await login('+77210000000');
    trainer = await login('+77210000001');
    await db.query(`update users set is_moderator = true, platform_role = 'owner' where id = $1`, [owner.userId]);
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    assert.equal((await call('GET', '/v1/mod/load-test', trainer.accessToken)).status, 403);
    assert.equal((await call('POST', '/v1/mod/load-test/start', trainer.accessToken, {})).status, 403);
    const st = await call('GET', '/v1/mod/load-test', owner.accessToken);
    assert.equal(st.status, 200);
    assert.equal(st.body.status, 'idle');
  });

  it('тестовый поток не виден владельцу и тренеру и удаляется уборкой', async () => {
    const s = await createStream(db, { name: 'Нагрузка X', ownerId: owner.userId, startDate: '2026-12-01', durationDays: 90, requireApproval: false });
    await db.query('update streams set is_test = true where id = $1', [s.id]);
    assert.ok(!(await list(owner.accessToken)).some((x) => x.id === s.id));
    assert.ok(!(await list(trainer.accessToken)).some((x) => x.id === s.id));
    await cleanupLoadTest(db, new FileStore(cfg.uploadDir));
    assert.equal((await db.query('select 1 from streams where id = $1', [s.id])).length, 0);
  });

  it('запуск: создаёт тестовых людей и после проверки всё удаляет', async () => {
    const r = await call('POST', '/v1/mod/load-test/start', owner.accessToken, { minutes: 2 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await call('POST', '/v1/mod/load-test/start', owner.accessToken, { minutes: 2 })).status, 409);
    let st: J = {};
    for (let i = 0; i < 600; i++) {
      st = (await call('GET', '/v1/mod/load-test', owner.accessToken)).body;
      if (['done', 'stopped', 'failed'].includes(st.status)) break;
      if (st.status === 'running') await call('POST', '/v1/mod/load-test/stop', owner.accessToken);
      await new Promise((res) => setTimeout(res, 200));
    }
    assert.ok(['done', 'stopped'].includes(st.status), JSON.stringify(st));
    assert.equal((await db.query('select 1 from streams where is_test')).length, 0);
    assert.equal((await db.query(`select 1 from users where name like 'Тест% Нагрузка%' or name like 'Команда%'`)).length, 0);
    assert.ok((await db.query('select 1 from users where id = $1', [owner.userId])).length);
  });
});
