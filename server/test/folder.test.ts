/** Папка VP: видят все, кто вошёл; менять могут только тренер и владелец. */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const uploads = mkdtempSync(path.join(tmpdir(), 'kaktus-uploads-'));

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  db = await openDb({ url });
  if (url) await db.query('drop schema public cascade; create schema public');
  await migrate(db);
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true', UPLOAD_DIR: uploads }), {
    logger: false,
    messenger: { sendSms: async () => {}, sendEmail: async () => {} },
    push: { notifyUser: async () => {} },
  });
});
after(async () => {
  await app.close();
  await db.close();
});

type Res = { status: number; body: Record<string, unknown> & { [k: string]: unknown }; raw: Buffer; type?: string };
async function call(method: string, url: string, token?: string, body?: unknown, type?: string): Promise<Res> {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  if (type) headers['content-type'] = type;
  const res = await app.inject({ method: method as 'GET', url, headers, payload: body as string });
  let json: Res['body'] = {};
  try {
    json = res.json();
  } catch {}
  return { status: res.statusCode, body: json, raw: res.rawPayload, type: String(res.headers['content-type'] ?? '') };
}
async function login(target: string) {
  const r = await call('POST', '/v1/auth/request-code', undefined, { channel: 'sms', target });
  return (await call('POST', '/v1/auth/verify', undefined, { channel: 'sms', target, code: r.body.devCode })).body as { accessToken: string; userId: string };
}

type Folder = { canEdit: boolean; sections: { id: string; title: string; body: string }[] };

describe('Папка VP', () => {
  let owner: { accessToken: string; userId: string };
  let trainer: { accessToken: string; userId: string };
  let mod: { accessToken: string; userId: string };
  let anna: { accessToken: string; userId: string };

  it('подготовка', async () => {
    owner = await login('+77060000000');
    trainer = await login('+77060000001');
    mod = await login('+77060000002');
    anna = await login('+77060000003');
    await db.query(`update users set is_moderator = true, platform_role = 'owner' where id = $1`, [owner.userId]);
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    await db.query(`update users set is_moderator = true where id = $1`, [mod.userId]);
  });

  it('без входа — нельзя; участник и модератор видят исходную папку, но не меняют', async () => {
    assert.equal((await call('GET', '/v1/folder')).status, 401);
    const a = await call('GET', '/v1/folder', anna.accessToken);
    assert.equal(a.status, 200);
    const f = a.body as unknown as Folder;
    assert.equal(f.canEdit, false);
    assert.equal(f.sections.length, 12);
    assert.equal(f.sections[0].title, 'Видение и цель VECTOR PRO {N}');
    assert.equal((f as unknown as { number: number }).number, 61, 'без потока — номер образца');
    const m = (await call('GET', '/v1/folder', mod.accessToken)).body as unknown as Folder;
    assert.equal(m.canEdit, false);
    assert.equal(m.sections.length, 12, 'исходная папка кладётся один раз');
    const id = f.sections[1].id;
    assert.equal((await call('PUT', `/v1/folder/sections/${id}`, anna.accessToken, { title: 'Взлом', body: '' })).status, 403);
    assert.equal((await call('PUT', `/v1/folder/sections/${id}`, mod.accessToken, { title: 'Взлом', body: '' })).status, 403);
    assert.equal((await call('DELETE', `/v1/folder/sections/${id}`, mod.accessToken)).status, 403);
    assert.equal((await call('POST', '/v1/folder/sections', anna.accessToken, { title: 'Новый' })).status, 403);
  });

  it('тренер и владелец меняют, добавляют, двигают и удаляют разделы', async () => {
    const f = (await call('GET', '/v1/folder', trainer.accessToken)).body as unknown as Folder;
    assert.equal(f.canEdit, true);
    const first = f.sections[0].id;
    const e = await call('PUT', `/v1/folder/sections/${first}`, trainer.accessToken, { title: 'Видение VP 62', body: 'Новый текст' });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    const add = await call('POST', '/v1/folder/sections', owner.accessToken, { title: 'Контакты тренера', body: 'Пишите в чат' });
    assert.equal(add.status, 200);
    const newId = String(add.body.id);
    let s = (add.body as unknown as Folder).sections;
    assert.equal(s.at(-1)?.title, 'Контакты тренера');
    s = ((await call('POST', `/v1/folder/sections/${newId}/move`, owner.accessToken, { dir: 'up' })).body as unknown as Folder).sections;
    assert.equal(s.at(-2)?.id, newId);
    const del = await call('DELETE', `/v1/folder/sections/${newId}`, trainer.accessToken);
    assert.equal(del.status, 200);
    const a = (await call('GET', '/v1/folder', anna.accessToken)).body as unknown as Folder;
    assert.equal(a.sections.length, 12);
    assert.equal(a.sections[0].title, 'Видение VP 62');
    assert.equal(a.sections[0].body, 'Новый текст');
    assert.equal((await call('PUT', `/v1/folder/sections/${first}`, owner.accessToken, { title: '  ', body: '' })).status, 400, 'пустой заголовок нельзя');
  });

  it('номер для меток: участник — свой поток, команда — свой, тренер — самый новый', async () => {
    const num = async (tok: string) => ((await call('GET', '/v1/folder', tok)).body as unknown as { number: number }).number;
    const a = (await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'Vector Pro 62', requireApproval: false })).body;
    await db.query(`update streams set created_at = now() - interval '1 day' where id = $1`, [a.id]);
    await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'VP63', requireApproval: false });
    await call('POST', '/v1/me/consent', anna.accessToken, { version: 'v1' });
    assert.equal((await call('POST', '/v1/me/join', anna.accessToken, { code: a.code })).status, 200);
    await db.query(`insert into stream_moderators (stream_id, user_id, role) values ($1, $2, 'moderator')`, [a.id, mod.userId]);
    assert.equal(await num(anna.accessToken), 62);
    assert.equal(await num(mod.accessToken), 62);
    assert.equal(await num(trainer.accessToken), 63);
  });
});
