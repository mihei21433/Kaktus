/** Шаги прошедших дней закрыты: отмечать — только сегодня, удалять — только сегодняшние и будущие; «каждый день» обрывается, история остаётся. */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { addDays, todayIn } from '../src/lib/time.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const uploads = mkdtempSync(path.join(tmpdir(), 'kaktus-uploads-'));
const today = todayIn('Asia/Almaty');
const yesterday = addDays(today, -1);
const tomorrow = addDays(today, 1);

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

describe('Шаги прошедших дней', () => {
  let anna: { accessToken: string; userId: string };
  let mid: string;
  let goalId: string;
  const ins = async (date: string, repeat = false) => {
    const [r] = await db.query<{ id: string }>(
      `insert into tasks (id, membership_id, goal_id, text, date, repeat_daily) values (gen_random_uuid(), $1, $2, 'Шаг', $3, $4) returning id`,
      [mid, goalId, date, repeat],
    );
    return r.id;
  };
  const stateTask = async (id: string) =>
    ((await call('GET', '/v1/me/state', anna.accessToken)).body.tasks as { id: string; endDate?: string; completions: Record<string, boolean> }[]).find((t) => t.id === id);

  it('подготовка', async () => {
    const mod = await login('+77040000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [mod.userId]);
    const s = await call('POST', '/v1/mod/streams', mod.accessToken, { name: 'Поток', requireApproval: false });
    anna = await login('+77040000001');
    await call('POST', '/v1/me/consent', anna.accessToken, { version: 'v1' });
    await call('POST', '/v1/me/join', anna.accessToken, { code: s.body.code });
    mid = (await db.query<{ id: string }>('select id from memberships where user_id = $1', [anna.userId]))[0].id;
    goalId = (await db.query<{ id: string }>('select id from goals where membership_id = $1 limit 1', [mid]))[0].id;
  });

  it('добавлять — только на сегодня и вперёд', async () => {
    const add = (date: string) => call('POST', '/v1/me/tasks', anna.accessToken, { id: crypto.randomUUID(), goalId, text: 'Новый', date });
    assert.equal((await add(yesterday)).status, 403);
    assert.equal((await add(today)).status, 200);
    assert.equal((await add(tomorrow)).status, 200);
  });

  it('отмечать — только сегодня', async () => {
    const id = await ins(addDays(today, -3), true);
    const mark = (date: string) => call('PUT', `/v1/me/tasks/${id}/completions/${date}`, anna.accessToken, { done: true });
    assert.equal((await mark(yesterday)).status, 403);
    assert.equal((await mark(tomorrow)).status, 400);
    assert.equal((await mark(today)).status, 200);
  });

  it('удалять — только сегодняшние и будущие; разовый шаг прошедшего дня — нельзя', async () => {
    const past = await ins(yesterday);
    assert.equal((await call('DELETE', `/v1/me/tasks/${past}`, anna.accessToken)).status, 403);
    assert.ok(await stateTask(past));
    const now = await ins(today);
    assert.equal((await call('DELETE', `/v1/me/tasks/${now}`, anna.accessToken)).status, 200);
    assert.equal(await stateTask(now), undefined);
  });

  it('«каждый день», начатый раньше: пропадает с сегодня, прошлые дни и галочки остаются', async () => {
    const id = await ins(addDays(today, -3), true);
    await db.query(`insert into task_completions (task_id, date, done) values ($1, $2, true)`, [id, addDays(today, -2)]);
    const r = await call('DELETE', `/v1/me/tasks/${id}`, anna.accessToken);
    assert.equal(r.status, 200);
    const t = await stateTask(id);
    assert.equal(t?.endDate, yesterday);
    assert.deepEqual(t?.completions, { [addDays(today, -2)]: true });
    const fresh = await ins(today, true);
    assert.equal((await call('DELETE', `/v1/me/tasks/${fresh}`, anna.accessToken)).status, 200);
    assert.equal(await stateTask(fresh), undefined, 'начатый сегодня — удаляется целиком');
  });
});
