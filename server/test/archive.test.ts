/** Архив и удаление потоков. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { todayIn } from '../src/lib/time.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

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

describe('Архив и удаление потоков', () => {
  let owner: { accessToken: string; userId: string };
  let trainer: { accessToken: string; userId: string };
  let coord: { accessToken: string; userId: string };
  let anna: { accessToken: string; userId: string };
  let s: J;

  it('подготовка', async () => {
    owner = await login('+77170000000');
    trainer = await login('+77170000001');
    await db.query(`update users set is_moderator = true, platform_role = 'owner' where id = $1`, [owner.userId]);
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    s = (await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'Тестовый поток', requireApproval: false })).body;
    await call('POST', `/v1/mod/streams/${s.id}/team`, trainer.accessToken, { contact: '+77170000002', role: 'coordinator' });
    coord = await login('+77170000002');
    anna = await login('+77170000003');
    await call('POST', '/v1/me/consent', anna.accessToken, { version: 'v1' });
    assert.equal((await call('POST', '/v1/me/join', anna.accessToken, { code: s.code })).status, 200);
    await call('PUT', `/v1/me/statements/${todayIn('Asia/Almaty')}`, anna.accessToken, { text: 'Заявление' });
  });

  it('координатор не архивирует; тренер архивирует — поток пропадает из списков, вступить нельзя', async () => {
    assert.equal((await call('POST', `/v1/mod/streams/${s.id}/archive`, coord.accessToken)).status, 403);
    assert.equal((await call('POST', `/v1/mod/streams/${s.id}/archive`, trainer.accessToken)).status, 200);
    for (const t of [trainer, coord, owner]) {
      assert.equal((await call('GET', '/v1/mod/streams', t.accessToken)).body.length, 0);
      assert.equal((await call('GET', '/v1/mod/overview', t.accessToken)).body.streams.length, 0);
    }
    const arch = (await call('GET', '/v1/mod/streams?archived=true', trainer.accessToken)).body;
    assert.equal(arch.length, 1);
    assert.equal(arch[0].archived, true);
    assert.ok(arch[0].archivedAt);
    // напрямую поток открывается (настройки, досье — данные сохранены)
    assert.equal((await call('GET', `/v1/mod/streams/${s.id}/members`, trainer.accessToken)).body.length, 1);
    const st = (await call('GET', '/v1/me/state', anna.accessToken)).body;
    assert.equal(st.membership.stream.archived, true);
    const boris = await login('+77170000004');
    await call('POST', '/v1/me/consent', boris.accessToken, { version: 'v1' });
    assert.equal((await call('POST', '/v1/me/join', boris.accessToken, { code: s.code })).body.error, 'stream_archived');
    // вернуть из архива
    assert.equal((await call('POST', `/v1/mod/streams/${s.id}/unarchive`, owner.accessToken)).status, 200);
    assert.equal((await call('GET', '/v1/mod/streams', trainer.accessToken)).body.length, 1);
  });

  it('приглашение: ссылка и QR-картинка, только своей команде', async () => {
    const r = await call('GET', `/v1/mod/streams/${s.id}/invite`, coord.accessToken);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.url, `https://app.vectorfamily.kz/invite?code=${s.code}`);
    assert.match(r.body.qr, /^data:image\/png;base64,/);
    assert.equal((await call('GET', `/v1/mod/streams/${s.id}/invite`, anna.accessToken)).status, 403);
  });

  it('удалить навсегда может только владелец, с верным названием; данные участников удаляются', async () => {
    assert.equal((await call('DELETE', `/v1/mod/streams/${s.id}`, trainer.accessToken, { confirmName: 'Тестовый поток' })).status, 403);
    assert.equal((await call('DELETE', `/v1/mod/streams/${s.id}`, owner.accessToken, { confirmName: 'Другой' })).body.error, 'confirm_name');
    const del = await call('DELETE', `/v1/mod/streams/${s.id}`, owner.accessToken, { confirmName: ' тестовый ПОТОК ' });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    assert.equal(del.body.members, 1);
    for (const t of ['streams', 'memberships', 'statements', 'stream_moderators']) {
      const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from ${t}`);
      assert.equal(n, 0, t);
    }
    // участница может вступить в другой поток
    const st = (await call('GET', '/v1/me/state', anna.accessToken)).body;
    assert.equal(st.membership.status, 'none');
  });
});
