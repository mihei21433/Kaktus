/** Make Over: фото только с согласием и только своему потоку, цветотип, план WOW 14, индекс образа. */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { beautyIndex, currentCheckpoint, DEFAULT_PLAN, makeoverDay } from '../src/makeover.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const uploads = mkdtempSync(path.join(tmpdir(), 'kaktus-uploads-'));
const JPG = readFileSync(path.join(import.meta.dirname, 'fixtures', 'blank-photo.jpg'));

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

type Photo = { id: string; checkpoint: number; shot: string; url: string };
type Makeover = {
  start: string | null;
  day: number | null;
  checkpoint: number;
  plan: { title: string; items: string[] }[];
  planCustom: boolean;
  done: Record<string, number[]>;
  consent: boolean;
  season: string | null;
  seasonConfirmed: boolean;
  photos: Photo[];
  index: { checkpoint: number; value: number } | null;
};

describe('Make Over: расчёты', () => {
  it('день, контрольный день и индекс образа', () => {
    assert.equal(makeoverDay(null, '2026-12-07'), null);
    assert.equal(makeoverDay('2026-12-08', '2026-12-07'), null, 'до старта дня нет');
    assert.equal(makeoverDay('2026-12-01', '2026-12-07'), 7);
    assert.equal(currentCheckpoint(null), 1);
    assert.equal(currentCheckpoint(13), 1);
    assert.equal(currentCheckpoint(14), 14);
    assert.equal(currentCheckpoint(45), 30);
    assert.equal(currentCheckpoint(120), 90);
    assert.equal(beautyIndex([]), null);
    // 9 направлений по 2 балла = 18; 2 «получилось» + 1 «в процессе» = 5 → 28 %
    const ix = beautyIndex([
      { area: 'hair', checkpoint: 14, level: 2 },
      { area: 'skin', checkpoint: 14, level: 2 },
      { area: 'color', checkpoint: 14, level: 1 },
      { area: 'hair', checkpoint: 30, level: 0 },
    ]);
    assert.deepEqual(ix, { checkpoint: 30, value: 0, marked: 1 }, 'индекс — по последнему дню с отметками');
    assert.equal(DEFAULT_PLAN.length, 14);
  });
});

describe('Make Over', () => {
  let trainer: { accessToken: string; userId: string };
  let mod: { accessToken: string; userId: string };
  let otherMod: { accessToken: string; userId: string };
  let anna: { accessToken: string; userId: string };
  let streamId = '';
  let membershipId = '';

  it('подготовка: поток, участница, модератор чужого потока', async () => {
    trainer = await login('+77070000001');
    mod = await login('+77070000002');
    otherMod = await login('+77070000003');
    anna = await login('+77070000004');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    await db.query(`update users set is_moderator = true where id = any($1)`, [[mod.userId, otherMod.userId]]);
    const s = (await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'VP 70', requireApproval: false })).body;
    streamId = String(s.id);
    const other = (await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'VP 71', requireApproval: false })).body;
    await db.query(`insert into stream_moderators (stream_id, user_id, role) values ($1, $2, 'moderator'), ($3, $4, 'moderator')`, [streamId, mod.userId, other.id, otherMod.userId]);
    await call('POST', '/v1/me/consent', anna.accessToken, { version: 'v1' });
    assert.equal((await call('POST', '/v1/me/join', anna.accessToken, { code: s.code })).status, 200);
    const [m] = await db.query<{ id: string }>('select id from memberships where user_id = $1', [anna.userId]);
    membershipId = m.id;
  });

  it('без потока раздел недоступен; в потоке — стандартный план и пустой профиль', async () => {
    const stranger = await login('+77070000009');
    assert.equal((await call('GET', '/v1/me/makeover', stranger.accessToken)).status, 409);
    const r = await call('GET', '/v1/me/makeover', anna.accessToken);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body as unknown as Makeover;
    assert.equal(d.start, null);
    assert.equal(d.day, null);
    assert.equal(d.checkpoint, 1);
    assert.equal(d.plan.length, 14);
    assert.equal(d.planCustom, false);
    assert.equal(d.consent, false);
    assert.deepEqual(d.photos, []);
  });

  it('фото — только после согласия, только картинки; повторная загрузка заменяет кадр', async () => {
    const url = '/v1/me/makeover/photos/1/front';
    const no = await call('PUT', url, anna.accessToken, JPG, 'image/jpeg');
    assert.equal(no.status, 409);
    assert.equal(no.body.error, 'no_consent');
    assert.equal((await call('POST', '/v1/me/makeover/consent', anna.accessToken)).status, 200);
    assert.equal((await call('PUT', url, anna.accessToken, Buffer.from('%PDF-1.4 '.repeat(20)), 'application/pdf')).status, 415);
    assert.equal((await call('PUT', '/v1/me/makeover/photos/7/front', anna.accessToken, JPG, 'image/jpeg')).status, 400, 'дня 7 нет среди контрольных');
    assert.equal((await call('PUT', '/v1/me/makeover/photos/1/back', anna.accessToken, JPG, 'image/jpeg')).status, 400);
    const first = await call('PUT', url, anna.accessToken, JPG, 'image/jpeg');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const [p1] = await db.query<{ file_path: string }>('select file_path from makeover_photos where id = $1', [first.body.id]);
    assert.equal((await call('PUT', url, anna.accessToken, JPG, 'image/jpeg')).status, 200);
    assert.equal(existsSync(path.join(uploads, p1.file_path)), false, 'старый файл кадра удалён');
    assert.equal((await call('PUT', '/v1/me/makeover/photos/14/full', anna.accessToken, JPG, 'image/jpeg')).status, 200);
    const d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.equal(d.photos.length, 2);
    const img = await call('GET', d.photos[0].url);
    assert.equal(img.status, 200, 'ссылка открывается без заголовка авторизации');
    assert.equal(img.type, 'image/jpeg');
    assert.equal(img.raw.length, JPG.length);
    assert.equal((await call('GET', '/v1/files/makeover/abc')).status, 403);
  });

  it('фото видит команда своего потока (с записью в журнал), но не модератор другого потока', async () => {
    assert.equal((await call('GET', `/v1/mod/members/${membershipId}/makeover`, otherMod.accessToken)).status, 404);
    assert.equal((await call('GET', `/v1/mod/members/${membershipId}/makeover`, anna.accessToken)).status, 403);
    const r = await call('GET', `/v1/mod/members/${membershipId}/makeover`, mod.accessToken);
    assert.equal(r.status, 200);
    assert.equal((r.body as unknown as Makeover).photos.length, 2);
    const log = (await call('GET', '/v1/me/access-log', anna.accessToken)).body as unknown as { kind: string }[];
    assert.ok(log.some((x) => x.kind === 'makeover'));
    assert.equal((await call('GET', `/v1/mod/members/${membershipId}/makeover`, trainer.accessToken)).status, 200, 'тренер видит все потоки');
  });

  it('цветотип: участник выбирает по тесту, тренер подтверждает; новый тест снимает подтверждение', async () => {
    assert.equal((await call('PUT', '/v1/me/makeover/season', anna.accessToken, { season: 'purple-moon' })).status, 400);
    assert.equal((await call('PUT', '/v1/me/makeover/season', anna.accessToken, { season: 'soft-summer' })).status, 200);
    assert.equal((await call('PUT', `/v1/mod/members/${membershipId}/makeover/season`, otherMod.accessToken, { season: 'deep-winter', confirmed: true })).status, 404);
    assert.equal((await call('PUT', `/v1/mod/members/${membershipId}/makeover/season`, mod.accessToken, { season: 'cool-summer', confirmed: true })).status, 200);
    let d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.equal(d.season, 'cool-summer');
    assert.equal(d.seasonConfirmed, true);
    await call('PUT', '/v1/me/makeover/season', anna.accessToken, { season: 'light-summer' });
    d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.equal(d.seasonConfirmed, false);
  });

  it('план WOW 14: отметки, дата старта, свой план потока и возврат к стандартному', async () => {
    assert.equal((await call('PUT', '/v1/me/makeover/done', anna.accessToken, { day: 1, item: 0, done: true })).status, 200);
    assert.equal((await call('PUT', '/v1/me/makeover/done', anna.accessToken, { day: 1, item: 2, done: true })).status, 200);
    assert.equal((await call('PUT', '/v1/me/makeover/done', anna.accessToken, { day: 2, item: 5, done: true })).status, 404, 'во втором дне два пункта');
    assert.equal((await call('PUT', '/v1/me/makeover/done', anna.accessToken, { day: 15, item: 0, done: true })).status, 400);
    await call('PUT', '/v1/me/makeover/done', anna.accessToken, { day: 1, item: 2, done: false });
    let d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.deepEqual(d.done, { 1: [0] });

    assert.equal((await call('PUT', `/v1/mod/streams/${streamId}/makeover`, otherMod.accessToken, { start: '2026-01-01' })).status, 404);
    assert.equal((await call('PUT', `/v1/mod/streams/${streamId}/makeover`, anna.accessToken, { start: '2026-01-01' })).status, 403);
    const start = new Date(Date.now() - 15 * 86_400_000).toISOString().slice(0, 10);
    assert.equal((await call('PUT', `/v1/mod/streams/${streamId}/makeover`, mod.accessToken, { start })).status, 200);
    d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.ok(d.day === 16 || d.day === 15 || d.day === 17, `день ${d.day}`);
    assert.equal(d.checkpoint, 14);

    const plan = Array.from({ length: 14 }, (_, i) => ({ title: `День ${i + 1}`, items: ['Одно задание'] }));
    assert.equal((await call('PUT', `/v1/mod/streams/${streamId}/makeover`, mod.accessToken, { plan: plan.slice(0, 3) })).status, 400);
    assert.equal((await call('PUT', `/v1/mod/streams/${streamId}/makeover`, mod.accessToken, { plan })).status, 200);
    d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.equal(d.planCustom, true);
    assert.equal(d.plan[0].title, 'День 1');
    assert.deepEqual(d.done, { 1: [0] });
    await call('PUT', `/v1/mod/streams/${streamId}/makeover`, mod.accessToken, { plan: null });
    d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.equal(d.planCustom, false);
  });

  it('индекс образа: отметки тренера и сводка потока', async () => {
    const mark = (area: string, checkpoint: number, level: number | null) =>
      call('PUT', `/v1/mod/members/${membershipId}/makeover/marks`, mod.accessToken, { area, checkpoint, level });
    assert.equal((await mark('hair', 1, 2)).status, 400, 'на день 1 отметок нет — это точка А');
    assert.equal((await mark('aura', 14, 2)).status, 400);
    assert.equal((await mark('hair', 14, 2)).status, 200);
    assert.equal((await mark('skin', 14, 1)).status, 200);
    assert.equal((await mark('color', 14, 2)).status, 200);
    assert.equal((await mark('color', 14, null)).status, 200);
    const d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.deepEqual(d.index, { checkpoint: 14, value: 17, marked: 2 });

    const r = await call('GET', `/v1/mod/streams/${streamId}/makeover`, mod.accessToken);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rows = r.body.rows as { name: string; consent: boolean; photos: Record<string, number>; season: string; plan: { done: number; total: number }; index: { value: number } }[];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].consent, true);
    assert.deepEqual(rows[0].photos, { 1: 1, 14: 1 });
    assert.equal(rows[0].season, 'light-summer');
    assert.equal(rows[0].plan.done, 1);
    assert.equal(rows[0].plan.total, DEFAULT_PLAN.reduce((s, x) => s + x.items.length, 0));
    assert.equal(rows[0].index.value, 17);
    assert.equal((await call('GET', `/v1/mod/streams/${streamId}/makeover`, otherMod.accessToken)).status, 404);
  });

  it('отзыв согласия удаляет все фото с диска', async () => {
    const rows = await db.query<{ file_path: string }>('select file_path from makeover_photos where membership_id = $1', [membershipId]);
    assert.equal(rows.length, 2);
    const r = await call('DELETE', '/v1/me/makeover/consent', anna.accessToken);
    assert.equal(r.status, 200);
    assert.equal(r.body.removed, 2);
    for (const p of rows) assert.equal(existsSync(path.join(uploads, p.file_path)), false);
    const d = (await call('GET', '/v1/me/makeover', anna.accessToken)).body as unknown as Makeover;
    assert.equal(d.consent, false);
    assert.deepEqual(d.photos, []);
    assert.equal(d.season, 'light-summer', 'цветотип остаётся');
  });
});
