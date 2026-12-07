/** Make Over: фото только с согласием и только своему потоку, цветотип, план WOW 14, индекс образа. */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import Anthropic from '@anthropic-ai/sdk';

import { AI_PER_DAY, LOOKS_PER_DAY, beautyIndex, currentCheckpoint, DEFAULT_PLAN, makeoverDay } from '../src/makeover.js';
import { LookAiError, LookInput, LookResult } from '../src/makeover-ai.js';
import { createLookImager, LookImageDeclined, LookImageFailed } from '../src/makeover-image.js';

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

  it('фото видит команда своего потока (без записи в журнал), но не модератор другого потока', async () => {
    assert.equal((await call('GET', `/v1/mod/members/${membershipId}/makeover`, otherMod.accessToken)).status, 404);
    assert.equal((await call('GET', `/v1/mod/members/${membershipId}/makeover`, anna.accessToken)).status, 403);
    const r = await call('GET', `/v1/mod/members/${membershipId}/makeover`, mod.accessToken);
    assert.equal(r.status, 200);
    assert.equal((r.body as unknown as Makeover).photos.length, 2);
    const log = (await call('GET', '/v1/me/access-log', anna.accessToken)).body as unknown as { kind: string }[];
    assert.equal(log.length, 0, 'просмотр фото Make Over в журнал не пишется');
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

/** Пример ответа ИИ по схеме LookResult. */
const LOOK: LookResult = {
  photoQuality: { ok: true, issues: [] },
  color: { season: 'soft-autumn', confidence: 'medium', undertone: 'warm', contrast: 'low', depth: 'medium', chroma: 'soft', why: 'Мягкий тёплый подтон.', alternative: 'soft-summer' },
  face: { shape: 'овал', features: 'выразительные глаза' },
  hair: { cuts: ['каре до плеч'], colors: ['тёплый каштан'], avoid: 'холодный пепельный', masterNote: 'Каре до плеч, тёплый каштан.' },
  brows: 'мягкая дуга',
  makeupOrGrooming: 'тёплые нюдовые тона',
  skin: 'увлажнение и SPF',
  style: { direction: 'quiet-luxury', why: 'спокойная элегантность', silhouettes: ['прямой жакет'], keyPieces: ['кашемировый джемпер'], avoid: 'кислотные цвета' },
  first14: ['стрижка', 'разбор гардероба', 'осанка 10 минут в день'],
  summary: 'Тёплая мягкая палитра и спокойная классика.',
};

describe('Make Over: ИИ-разбор', () => {
  let aiApp: Awaited<ReturnType<typeof buildApp>>;
  const calls: LookInput[] = [];
  let mode: 'ok' | 'decline' | 'busy' = 'ok';
  let user: { accessToken: string; userId: string };
  let coach: { accessToken: string; userId: string };
  let membershipId = '';

  async function req(method: string, url: string, token?: string, body?: unknown, type?: string): Promise<Res> {
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    if (type) headers['content-type'] = type;
    const res = await aiApp.inject({ method: method as 'GET', url, headers, payload: body as string });
    return { status: res.statusCode, body: res.json(), raw: res.rawPayload };
  }

  /** Запустить разбор и дождаться, пока фоновая задача закончится. */
  async function runAi() {
    const r = await req('POST', '/v1/me/makeover/ai', user.accessToken);
    if (r.status !== 202) return { start: r, data: null };
    for (let i = 0; i < 100; i++) {
      const d = (await req('GET', '/v1/me/makeover', user.accessToken)).body;
      if ((d.aiRun as { status: string } | null)?.status !== 'pending') return { start: r, data: d };
      await new Promise((ok) => setTimeout(ok, 10));
    }
    throw new Error('разбор не закончился');
  }

  before(async () => {
    aiApp = await buildApp(db, loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true', UPLOAD_DIR: uploads }), {
      logger: false,
      messenger: { sendSms: async () => {}, sendEmail: async () => {} },
      push: { notifyUser: async () => {} },
      lookAi: {
        model: 'test-model',
        async analyze(input) {
          calls.push(input);
          if (mode === 'decline') throw new LookAiError('Сервис ИИ отказался разбирать эти фото');
          if (mode === 'busy') throw new Anthropic.RateLimitError(429, undefined, 'rate limited', new Headers());
          return LOOK;
        },
      },
    });
  });
  after(() => aiApp.close());

  it('без ключа ИИ-разбор недоступен', async () => {
    const u = await login('+77070000020');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [u.userId]);
    coach = u;
    user = await login('+77070000021');
    await db.query(`update users set sex = 'female' where id = $1`, [user.userId]);
    const s = (await call('POST', '/v1/mod/streams', coach.accessToken, { name: 'VP 72', requireApproval: false })).body;
    await call('POST', '/v1/me/consent', user.accessToken, { version: 'v1' });
    assert.equal((await call('POST', '/v1/me/join', user.accessToken, { code: s.code })).status, 200);
    const [m] = await db.query<{ id: string }>('select id from memberships where user_id = $1', [user.userId]);
    membershipId = m.id;
    const d = (await call('GET', '/v1/me/makeover', user.accessToken)).body;
    assert.equal(d.aiAvailable, false);
    assert.equal(d.ai, null);
    const r = await call('POST', '/v1/me/makeover/ai', user.accessToken);
    assert.equal(r.status, 503);
    assert.equal(r.body.error, 'ai_unavailable');
    const d2 = (await req('GET', '/v1/me/makeover', user.accessToken)).body;
    assert.equal(d2.aiAvailable, true);
    assert.equal(d2.aiConsent, false);
    assert.equal(d2.aiLeft, AI_PER_DAY);
  });

  it('нужны отдельное согласие на ИИ и фото анфас', async () => {
    const no = await req('POST', '/v1/me/makeover/ai', user.accessToken);
    assert.equal(no.status, 409);
    assert.equal(no.body.error, 'no_ai_consent');
    assert.equal((await req('POST', '/v1/me/makeover/ai-consent', user.accessToken)).status, 200);
    const noPhoto = await req('POST', '/v1/me/makeover/ai', user.accessToken);
    assert.equal(noPhoto.status, 409);
    assert.equal(noPhoto.body.error, 'no_front_photo');
    assert.equal(calls.length, 0, 'в ИИ ничего не ушло');
    const log = await db.query<{ kind: string }>('select kind from consent_log where user_id = $1 order by accepted_at', [user.userId]);
    assert.ok(log.some((l) => l.kind === 'makeover_ai'), 'согласие на ИИ в журнале согласий');
  });

  it('разбор идёт в фоне с последними фото каждого кадра и полом; результат видят участница и тренер', async () => {
    assert.equal((await req('POST', '/v1/me/makeover/consent', user.accessToken)).status, 200);
    const [c] = await db.query<{ kind: string }>(`select kind from consent_log where user_id = $1 and kind = 'makeover_photos'`, [user.userId]);
    assert.ok(c, 'согласие на хранение фото в журнале согласий');
    for (const url of ['/v1/me/makeover/photos/1/front', '/v1/me/makeover/photos/14/front', '/v1/me/makeover/photos/1/full']) {
      assert.equal((await req('PUT', url, user.accessToken, JPG, 'image/jpeg')).status, 200);
    }
    const { start, data: d } = await runAi();
    assert.equal(start.status, 202, JSON.stringify(start.body));
    assert.equal(start.body.status, 'pending');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].photos.map((p) => p.shot).sort(), ['front', 'full'], 'по кадру — одно, самое свежее фото');
    assert.equal(calls[0].photos[0].data.length, JPG.length);
    assert.equal(calls[0].sex, 'female');
    assert.ok(d);
    assert.equal(d.aiRun, null);
    assert.equal(d.aiConsent, true);
    assert.equal(d.aiLeft, AI_PER_DAY - 1);
    assert.equal((d.ai as { model: string; result: LookResult }).model, 'test-model');
    assert.equal((d.ai as { result: LookResult }).result.color.season, 'soft-autumn');
    const mod = (await req('GET', `/v1/mod/members/${membershipId}/makeover`, coach.accessToken)).body;
    assert.equal((mod.ai as { result: LookResult }).result.style.direction, 'quiet-luxury');
  });

  it('второй разбор, пока идёт первый, не запускается', async () => {
    const [job] = await db.query<{ id: string }>(`insert into makeover_ai (membership_id, model) values ($1, 'test-model') returning id`, [membershipId]);
    const r = await req('POST', '/v1/me/makeover/ai', user.accessToken);
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'ai_running');
    assert.equal(((await req('GET', '/v1/me/makeover', user.accessToken)).body.aiRun as { status: string }).status, 'pending');
    // зависший разбор (сервер перезапускали) показывается как прерванный
    await db.query(`update makeover_ai set created_at = now() - interval '30 minutes' where membership_id = $1 and status = 'done'`, [membershipId]);
    await db.query(`update makeover_ai set created_at = now() - interval '11 minutes' where id = $1`, [job.id]);
    const d = (await req('GET', '/v1/me/makeover', user.accessToken)).body;
    assert.equal((d.aiRun as { status: string }).status, 'failed');
    assert.equal((d.ai as { result: LookResult }).result.color.season, 'soft-autumn', 'прежний готовый разбор остаётся');
    await db.query('delete from makeover_ai where id = $1', [job.id]);
  });

  it('отказ ИИ и перегрузка сервиса — понятные ошибки; лимит в сутки', async () => {
    mode = 'decline';
    const declined = await runAi();
    assert.equal(declined.start.status, 202);
    assert.deepEqual(
      { status: (declined.data!.aiRun as { status: string }).status, error: (declined.data!.aiRun as { error: string }).error },
      { status: 'failed', error: 'Сервис ИИ отказался разбирать эти фото' },
    );
    mode = 'busy';
    const busy = await runAi();
    assert.match(String((busy.data!.aiRun as { error: string }).error), /перегружен/);
    assert.equal(busy.data!.aiLeft, AI_PER_DAY - 2, 'перегрузка не тратит лимит, отказ тратит');
    mode = 'ok';
    const ok = await runAi();
    assert.equal(ok.data!.aiRun, null);
    assert.equal(ok.data!.aiLeft, 0);
    const limit = await req('POST', '/v1/me/makeover/ai', user.accessToken);
    assert.equal(limit.status, 429);
    assert.equal(limit.body.error, 'ai_limit');
  });

  it('отзыв согласия на ИИ удаляет разборы, но не обнуляет лимит', async () => {
    assert.equal((await req('DELETE', '/v1/me/makeover/ai-consent', user.accessToken)).status, 200);
    const d = (await req('GET', '/v1/me/makeover', user.accessToken)).body;
    assert.equal(d.aiConsent, false);
    assert.equal(d.ai, null);
    assert.equal(d.aiLeft, 0);
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from makeover_ai where membership_id = $1', [membershipId]);
    assert.equal(n, 0);
    assert.equal((d.photos as unknown[]).length, 3, 'фото остаются — это отдельное согласие');
    await req('POST', '/v1/me/makeover/ai-consent', user.accessToken);
    assert.equal((await req('POST', '/v1/me/makeover/ai', user.accessToken)).status, 429, 'повторное согласие не даёт новых разборов сверх лимита');
  });
});

describe('Make Over: примерка образа', () => {
  let looksApp: Awaited<ReturnType<typeof buildApp>>;
  const prompts: string[] = [];
  let mode: 'ok' | 'decline' | 'busy' = 'ok';
  let user: { accessToken: string; userId: string };
  let coach: { accessToken: string; userId: string };
  let membershipId = '';
  const PNG = readFileSync(path.join(import.meta.dirname, 'fixtures', 'blank-photo.jpg'));

  async function req(method: string, url: string, token?: string, body?: unknown, type?: string): Promise<Res> {
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    if (type) headers['content-type'] = type;
    const res = await looksApp.inject({ method: method as 'GET', url, headers, payload: body as string });
    let json: Res['body'] = {};
    try {
      json = res.json();
    } catch {}
    return { status: res.statusCode, body: json, raw: res.rawPayload, type: String(res.headers['content-type'] ?? '') };
  }
  type Look = { id: string; kind: string; label: string; status: string; error: string | null; chosen: boolean; url: string | null };
  async function state() {
    return (await req('GET', '/v1/me/makeover', user.accessToken)).body as Record<string, unknown> & { looks: Look[] };
  }
  /** Запустить примерку и дождаться конца фоновой задачи. */
  async function tryOn(body: unknown) {
    const r = await req('POST', '/v1/me/makeover/looks', user.accessToken, body);
    if (r.status !== 202) return { start: r, look: null };
    for (let i = 0; i < 100; i++) {
      const look = (await state()).looks.find((l) => l.id === r.body.id)!;
      if (look.status !== 'pending') return { start: r, look };
      await new Promise((ok) => setTimeout(ok, 10));
    }
    throw new Error('примерка не закончилась');
  }

  before(async () => {
    looksApp = await buildApp(db, loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true', UPLOAD_DIR: uploads }), {
      logger: false,
      messenger: { sendSms: async () => {}, sendEmail: async () => {} },
      push: { notifyUser: async () => {} },
      lookAi: null,
      lookImager: {
        model: 'test-image',
        async generate({ prompt }) {
          prompts.push(prompt);
          if (mode === 'decline') throw new LookImageDeclined('Сервис не стал менять это фото');
          if (mode === 'busy') throw new LookImageFailed('Сервис генерации перегружен. Попробуйте через пару минут', 429);
          return PNG;
        },
      },
    });
  });
  after(() => looksApp.close());

  it('без ключа примерка недоступна; варианты зависят от пола', async () => {
    coach = await login('+77070000030');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [coach.userId]);
    user = await login('+77070000031');
    await db.query(`update users set sex = 'male' where id = $1`, [user.userId]);
    const s = (await call('POST', '/v1/mod/streams', coach.accessToken, { name: 'VP 73', requireApproval: false })).body;
    await call('POST', '/v1/me/consent', user.accessToken, { version: 'v1' });
    assert.equal((await call('POST', '/v1/me/join', user.accessToken, { code: s.code })).status, 200);
    const [m] = await db.query<{ id: string }>('select id from memberships where user_id = $1', [user.userId]);
    membershipId = m.id;
    assert.equal((await call('GET', '/v1/me/makeover', user.accessToken)).body.looksAvailable, false);
    const off = await call('POST', '/v1/me/makeover/looks', user.accessToken, { kind: 'face', face: 'Лёгкая щетина' });
    assert.equal(off.status, 503);
    assert.equal(off.body.error, 'looks_unavailable');
    const d = await state();
    assert.equal(d.looksAvailable, true);
    assert.equal(d.looksConsent, false);
    assert.equal(d.looksLeft, LOOKS_PER_DAY);
    const opts = d.lookOptions as { cuts: string[]; face: string[]; styles: string[] };
    assert.ok(opts.face.includes('Лёгкая щетина'), 'мужчине — груминг');
    assert.ok(!opts.face.some((f) => /макияж/i.test(f)));
    assert.equal(opts.styles.length, 6);
  });

  it('нужны согласие, фото и вариант из списка', async () => {
    const no = await req('POST', '/v1/me/makeover/looks', user.accessToken, { kind: 'face', face: 'Лёгкая щетина' });
    assert.equal(no.body.error, 'no_looks_consent');
    assert.equal((await req('POST', '/v1/me/makeover/looks-consent', user.accessToken)).status, 200);
    const [c] = await db.query(`select 1 from consent_log where user_id = $1 and kind = 'makeover_looks'`, [user.userId]);
    assert.ok(c, 'согласие в журнале согласий');
    const free = await req('POST', '/v1/me/makeover/looks', user.accessToken, { kind: 'face', face: 'сделай меня моделью с обложки' });
    assert.equal(free.status, 400, 'свободный текст не принимается');
    assert.equal(free.body.error, 'bad_option');
    assert.equal((await req('POST', '/v1/me/makeover/looks', user.accessToken, { kind: 'face', face: 'Лёгкая щетина' })).body.error, 'no_front_photo');
    await req('POST', '/v1/me/makeover/consent', user.accessToken);
    assert.equal((await req('PUT', '/v1/me/makeover/photos/1/front', user.accessToken, JPG, 'image/jpeg')).status, 200);
    assert.equal((await req('POST', '/v1/me/makeover/looks', user.accessToken, { kind: 'style', style: 'quiet-luxury' })).body.error, 'no_full_photo');
    assert.equal(prompts.length, 0, 'в сервис ничего не ушло');
  });

  it('картинка готовится в фоне, открывается по ссылке; её видит тренер; «мой выбор»', async () => {
    const { start, look } = await tryOn({ kind: 'hair', cut: 'Кроп с фейдом', color: 'Свой цвет' });
    assert.equal(start.status, 202, JSON.stringify(start.body));
    assert.ok(look);
    assert.equal(look.status, 'done');
    assert.equal(look.label, 'Кроп с фейдом');
    assert.match(prompts[0], /Кроп с фейдом/);
    assert.match(prompts[0], /keep the natural hair colour/);
    assert.match(prompts[0], /Do not beautify, slim/, 'черты и фигура не меняются');
    const img = await req('GET', look.url!);
    assert.equal(img.status, 200);
    assert.equal(img.type, 'image/jpeg');
    // ссылка на картинку не открывает фото и наоборот: в ссылке записан вид файла
    const [{ id: photoId }] = await db.query<{ id: string }>('select id from makeover_photos where membership_id = $1', [membershipId]);
    assert.notEqual(look.id, photoId);
    assert.equal((await req('PUT', `/v1/me/makeover/looks/${look.id}/chosen`, user.accessToken, { chosen: true })).status, 200);
    const mod = (await req('GET', `/v1/mod/members/${membershipId}/makeover`, coach.accessToken)).body as { looks: Look[] };
    assert.equal(mod.looks.length, 1);
    assert.equal(mod.looks[0].chosen, true);
    assert.equal((await req('GET', mod.looks[0].url!)).status, 200, 'тренер открывает картинку');
  });

  it('отказ и перегрузка сервиса — понятные ошибки; лимиты в сутки', async () => {
    mode = 'decline';
    const d1 = await tryOn({ kind: 'face', face: 'Лёгкая щетина' });
    assert.equal(d1.look!.status, 'failed');
    assert.equal(d1.look!.error, 'Сервис не стал менять это фото');
    mode = 'busy';
    const d2 = await tryOn({ kind: 'face', face: 'Полная борода' });
    assert.match(String(d2.look!.error), /перегружен/);
    assert.equal((await state()).looksLeft, LOOKS_PER_DAY - 2, 'отказ засчитан, перегрузка нет');
    mode = 'ok';
    for (let i = 0; i < LOOKS_PER_DAY - 2; i++) assert.equal((await tryOn({ kind: 'face', face: 'Чисто выбрит' })).look!.status, 'done');
    const limit = await req('POST', '/v1/me/makeover/looks', user.accessToken, { kind: 'face', face: 'Чисто выбрит' });
    assert.equal(limit.status, 429);
    assert.equal(limit.body.error, 'looks_limit');
  });

  it('удаление картинки и отзыв согласия удаляют файлы', async () => {
    const before = (await state()).looks;
    const done = before.filter((l) => l.status === 'done');
    const [one] = await db.query<{ file_path: string }>('select file_path from makeover_looks where id = $1', [done[0].id]);
    assert.equal((await req('DELETE', `/v1/me/makeover/looks/${done[0].id}`, user.accessToken)).status, 200);
    assert.equal(existsSync(path.join(uploads, one.file_path)), false);
    const files = await db.query<{ file_path: string }>('select file_path from makeover_looks where membership_id = $1 and file_path is not null', [membershipId]);
    assert.ok(files.length > 0);
    const r = await req('DELETE', '/v1/me/makeover/looks-consent', user.accessToken);
    assert.equal(r.status, 200);
    assert.equal(r.body.removed, before.length - 1);
    for (const f of files) assert.equal(existsSync(path.join(uploads, f.file_path)), false);
    const d = await state();
    assert.deepEqual(d.looks, []);
    assert.equal(d.looksConsent, false);
    assert.equal(d.looksLeft, 0, 'отзыв согласия не обнуляет лимит');
    assert.equal((d.photos as unknown[]).length, 1, 'фото остаются');
  });
});

describe('Make Over: клиент Gemini', () => {
  const ok = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('без ключа клиента нет', () => {
    assert.equal(createLookImager({ apiKey: '', model: 'm' }), null);
  });

  it('отправляет фото и текст, возвращает картинку из ответа', async () => {
    type Sent = { url: string; headers: Record<string, string>; body: { contents: { parts: Record<string, unknown>[] }[]; generationConfig: unknown } };
    const box: { sent?: Sent } = {};
    const img = (await import('sharp')).default({ create: { width: 8, height: 8, channels: 3, background: '#c00' } }).png().toBuffer();
    const fetchFn = (async (url: string, init: RequestInit) => {
      box.sent = { url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) };
      return ok({ candidates: [{ content: { parts: [{ text: 'вот' }, { inlineData: { mimeType: 'image/png', data: (await img).toString('base64') } }] } }] })();
    }) as unknown as typeof fetch;
    const g = createLookImager({ apiKey: 'k', model: 'img-model' }, fetchFn)!;
    const out = await g.generate({ photo: JPG, prompt: 'hair' });
    assert.equal(out[0], 0xff, 'результат — JPEG');
    const s = box.sent;
    assert.ok(s);
    assert.match(s.url, /\/v1beta\/models\/img-model:generateContent$/);
    assert.equal(s.headers['x-goog-api-key'], 'k');
    assert.deepEqual(s.body.generationConfig, { responseModalities: ['IMAGE'] });
    const parts = s.body.contents[0].parts;
    assert.equal((parts[0].inline_data as { mime_type: string }).mime_type, 'image/jpeg');
    assert.equal(parts[1].text, 'hair');
  });

  it('без картинки — отказ; 429 — сбой сервиса', async () => {
    const declined = createLookImager({ apiKey: 'k', model: 'm' }, ok({ candidates: [{ finishReason: 'IMAGE_SAFETY', content: { parts: [] } }] }) as unknown as typeof fetch)!;
    await assert.rejects(declined.generate({ photo: JPG, prompt: 'x' }), LookImageDeclined);
    const busy = createLookImager({ apiKey: 'k', model: 'm' }, ok({ error: {} }, 429) as unknown as typeof fetch)!;
    await assert.rejects(busy.generate({ photo: JPG, prompt: 'x' }), (e) => e instanceof LookImageFailed && e.status === 429);
  });
});

describe('Make Over: клиент OpenAI', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const MODELS = {
    data: [
      { id: 'gpt-4.1', created: 1 },
      { id: 'gpt-6.2-sol', created: 9 },
      { id: 'gpt-6.2-sol-mini', created: 10 },
      { id: 'gpt-6.2-pro', created: 11 },
      { id: 'gpt-realtime-2', created: 12 },
      { id: 'gpt-image-1', created: 2 },
      { id: 'gpt-image-2', created: 8 },
      { id: 'gpt-image-2-mini', created: 9 },
    ],
  };
  const cfg = { apiKey: 'sk-test', textModel: '', imageModel: '', baseUrl: 'https://api.openai.test/v1' };
  const sample: LookResult = {
    photoQuality: { ok: true, issues: [] },
    color: { season: 'soft-summer', confidence: 'medium', undertone: 'cool', contrast: 'low', depth: 'medium', chroma: 'soft', why: 'Мягкий контраст', alternative: null },
    face: { shape: 'овал', features: 'глаза' },
    hair: { cuts: ['Каре'], colors: ['Пепельный'], avoid: '—', masterNote: 'Каре до плеч' },
    brows: 'мягкая форма',
    makeupOrGrooming: 'нюд',
    skin: 'увлажнение',
    style: { direction: 'clean-aesthetic', why: 'лёгкость', silhouettes: ['прямой'], keyPieces: ['белая рубашка'], avoid: '—' },
    first14: ['Стрижка'],
    summary: 'Готово',
  };

  it('без ключа клиента нет; модели выбираются из доступных', async () => {
    const { createOpenAi, pickImageModel, pickTextModel } = await import('../src/makeover-openai.js');
    assert.equal(createOpenAi({ ...cfg, apiKey: '' }), null);
    assert.equal(pickTextModel(MODELS.data), 'gpt-6.2-sol', 'самая новая основная, без mini, pro и realtime');
    assert.equal(pickImageModel(MODELS.data), 'gpt-image-2');
  });

  it('разбор: фото и строгая схема уходят в chat/completions, ответ проверяется', async () => {
    const { createOpenAi } = await import('../src/makeover-openai.js');
    const sent: { url: string; body?: Record<string, unknown>; auth?: string }[] = [];
    const fetchFn = (async (url: string, init: RequestInit = {}) => {
      sent.push({ url, auth: (init.headers as Record<string, string>)?.Authorization, body: init.body ? JSON.parse(String(init.body)) : undefined });
      if (url.endsWith('/models')) return json(MODELS);
      return json({ choices: [{ message: { content: JSON.stringify(sample) } }] });
    }) as unknown as typeof fetch;
    const ai = createOpenAi(cfg, fetchFn)!;
    const out = await ai.analyzer.analyze({ photos: [{ shot: 'front', data: JPG }], sex: 'female' });
    assert.equal(out.color.season, 'soft-summer');
    const req = sent.find((s) => s.url.endsWith('/chat/completions'))!;
    assert.equal(req.auth, 'Bearer sk-test');
    assert.equal(req.body?.model, 'gpt-6.2-sol');
    const rf = req.body?.response_format as { json_schema: { strict: boolean; schema: { required: string[]; additionalProperties: boolean } } };
    assert.equal(rf.json_schema.strict, true);
    assert.equal(rf.json_schema.schema.additionalProperties, false);
    assert.ok(rf.json_schema.schema.required.includes('summary'));
    const user = (req.body?.messages as { content: { type: string; image_url?: { url: string } }[] }[])[1];
    assert.match(user.content.find((c) => c.type === 'image_url')!.image_url!.url, /^data:image\/jpeg;base64,/);
    // кроме фото — только подписи кадров и пол
    assert.deepEqual(user.content.filter((c) => c.type === 'text').length, 2);
  });

  it('разбор: отказ — понятная ошибка, 429 — перегрузка', async () => {
    const { createOpenAi, OpenAiError } = await import('../src/makeover-openai.js');
    const refusal = createOpenAi({ ...cfg, textModel: 'm' }, (async () => json({ choices: [{ message: { content: null, refusal: 'no' } }] })) as unknown as typeof fetch)!;
    await assert.rejects(refusal.analyzer.analyze({ photos: [{ shot: 'front', data: JPG }], sex: null }), LookAiError);
    const busy = createOpenAi({ ...cfg, textModel: 'm' }, (async () => json({ error: { message: 'rate' } }, 429)) as unknown as typeof fetch)!;
    await assert.rejects(busy.analyzer.analyze({ photos: [{ shot: 'front', data: JPG }], sex: null }), (e) => e instanceof OpenAiError && e.status === 429);
  });

  it('примерка: фото уходит в images/edits; неизвестные настройки — повтор попроще; модерация — отказ', async () => {
    const { createOpenAi } = await import('../src/makeover-openai.js');
    const png = await (await import('sharp')).default({ create: { width: 8, height: 8, channels: 3, background: '#0c0' } }).png().toBuffer();
    const forms: FormData[] = [];
    const fetchFn = (async (url: string, init: RequestInit = {}) => {
      if (url.endsWith('/models')) return json(MODELS);
      const f = init.body as FormData;
      forms.push(f);
      if (f.get('input_fidelity')) return json({ error: { message: "Unknown parameter: 'input_fidelity'." } }, 400);
      return json({ data: [{ b64_json: png.toString('base64') }] });
    }) as unknown as typeof fetch;
    const ai = createOpenAi(cfg, fetchFn)!;
    const out = await ai.imager.generate({ photo: JPG, prompt: 'hair' });
    assert.equal(out[0], 0xff, 'результат — JPEG');
    assert.equal(forms.length, 2);
    assert.equal(forms[1].get('model'), 'gpt-image-2');
    assert.equal(forms[1].get('prompt'), 'hair');
    assert.ok(forms[1].get('image') instanceof Blob);

    const blocked = createOpenAi({ ...cfg, imageModel: 'gpt-image-2' }, (async () =>
      json({ error: { message: 'Your request was rejected by the safety system.', code: 'moderation_blocked' } }, 400)) as unknown as typeof fetch)!;
    await assert.rejects(blocked.imager.generate({ photo: JPG, prompt: 'x' }), LookImageDeclined);
    const busy = createOpenAi({ ...cfg, imageModel: 'gpt-image-2' }, (async () => json({ error: { message: 'busy' } }, 503)) as unknown as typeof fetch)!;
    await assert.rejects(busy.imager.generate({ photo: JPG, prompt: 'x' }), (e) => e instanceof LookImageFailed && e.status === 503);
  });
});
