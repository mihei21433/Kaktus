/** Календарь потока: у каждого потока свой; меняют тренер и владелец; пуш накануне. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb, splitSql } from '../src/db/index.js';
import { runCalendarReminders } from '../src/reminders.js';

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

type Cal = { canEdit: boolean; streamName: string; events: { id: string; kind: string; title: string; startDate: string; endDate: string; time: string }[] };
const pushes: { userId: string; title: string; body: string }[] = [];
const push = { notifyUser: async (userId: string, title: string, body: string) => void pushes.push({ userId, title, body }) };

describe('Календарь', () => {
  let trainer: { accessToken: string; userId: string };
  let mod: { accessToken: string; userId: string };
  let anna: { accessToken: string; userId: string };
  let boris: { accessToken: string; userId: string };
  let s61: string;
  let s62: string;

  it('подготовка: два потока, модератор, участники', async () => {
    trainer = await login('+77190000000');
    mod = await login('+77190000001');
    anna = await login('+77190000002');
    boris = await login('+77190000003');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [trainer.userId]);
    await db.query(`update users set is_moderator = true where id = $1`, [mod.userId]);
    const a = (await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'VP61', requireApproval: false })).body;
    const b = (await call('POST', '/v1/mod/streams', trainer.accessToken, { name: 'VP62', requireApproval: false })).body;
    s61 = String(a.id);
    s62 = String(b.id);
    await db.query(`insert into stream_moderators (stream_id, user_id, role) values ($1, $2, 'moderator')`, [s61, mod.userId]);
    for (const [u, code] of [[anna, a.code], [boris, b.code]] as const) {
      await call('POST', '/v1/me/consent', u.accessToken, { version: 'v1' });
      assert.equal((await call('POST', '/v1/me/join', u.accessToken, { code })).status, 200);
    }
    // график VP61 с бумажного календаря кладётся миграцией в поток с «61» в названии
    const sql = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/db/migrations/026_calendar.sql'), 'utf8');
    const seed = splitSql(sql).find((q) => q.includes('insert into calendar_events'))!;
    await db.query(seed);
    const count = async (id: string) => (await db.query<{ n: number }>('select count(*)::int as n from calendar_events where stream_id = $1', [id]))[0].n;
    assert.equal(await count(s61), 52);
    assert.equal(await count(s62), 0);
    await db.query('delete from calendar_events');
  });

  it('тренер добавляет события; участник видит только свой поток и не меняет', async () => {
    const add = await call('POST', `/v1/mod/streams/${s61}/calendar`, trainer.accessToken, { kind: 'startup', title: 'Встреча по стартапу', startDate: '2026-12-14', time: '06:00' });
    assert.equal(add.status, 200, JSON.stringify(add.body));
    const w = await call('POST', `/v1/mod/streams/${s61}/calendar`, trainer.accessToken, { kind: 'weekend', title: 'II Weekend VP61', startDate: '2026-11-27', endDate: '2026-11-29' });
    const ev = (w.body as unknown as Cal).events;
    assert.deepEqual(ev.map((e) => e.title), ['II Weekend VP61', 'Встреча по стартапу'], 'по датам');
    assert.equal(ev[1].endDate, '2026-12-14', 'однодневное: конец = начало');
    await call('POST', `/v1/mod/streams/${s62}/calendar`, trainer.accessToken, { kind: 'buddy', title: 'День бадди', startDate: '2026-12-15' });

    const a = (await call('GET', '/v1/calendar', anna.accessToken)).body as unknown as Cal;
    assert.equal(a.canEdit, false);
    assert.equal(a.streamName, 'VP61');
    assert.equal(a.events.length, 2);
    const b = (await call('GET', '/v1/calendar', boris.accessToken)).body as unknown as Cal;
    assert.deepEqual(b.events.map((e) => e.title), ['День бадди'], 'у другого потока — свои даты');

    const id = a.events[0].id;
    assert.equal((await call('PUT', `/v1/mod/calendar/${id}`, anna.accessToken, { kind: 'buddy', title: 'x', startDate: '2026-12-01' })).status, 404);
    assert.equal((await call('DELETE', `/v1/mod/calendar/${id}`, mod.accessToken)).status, 403, 'модератор не удаляет события');
    assert.equal((await call('POST', `/v1/mod/streams/${s61}/calendar`, anna.accessToken, { kind: 'buddy', title: 'x', startDate: '2026-12-01' })).status, 404);
    const m = await call('GET', `/v1/mod/streams/${s61}/calendar`, mod.accessToken);
    assert.equal(m.status, 200, 'модератор своего потока смотрит');
    assert.equal((m.body as unknown as Cal).canEdit, true, 'модератор своего потока добавляет и меняет события');
    assert.equal((m.body as unknown as Cal & { canDelete: boolean }).canDelete, false);
    assert.equal((await call('GET', `/v1/mod/streams/${s62}/calendar`, mod.accessToken)).status, 404, 'чужой поток не виден');
  });

  it('проверки: даты, вид события; изменение и удаление', async () => {
    const bad = (body: object) => call('POST', `/v1/mod/streams/${s61}/calendar`, trainer.accessToken, body);
    assert.equal((await bad({ kind: 'party', title: 'x', startDate: '2026-12-01' })).status, 400);
    assert.equal((await bad({ kind: 'buddy', title: ' ', startDate: '2026-12-01' })).status, 400);
    assert.equal((await bad({ kind: 'buddy', title: 'x', startDate: '2026-12-05', endDate: '2026-12-01' })).status, 400);
    const a = (await call('GET', '/v1/calendar', anna.accessToken)).body as unknown as Cal;
    const id = a.events.find((e) => e.kind === 'startup')!.id;
    const e = await call('PUT', `/v1/mod/calendar/${id}`, trainer.accessToken, { kind: 'startup', title: 'Встреча по стартапу', startDate: '2026-12-15', time: '07:00' });
    assert.equal(e.status, 200);
    assert.equal((e.body as unknown as Cal).events.find((x) => x.id === id)?.time, '07:00');
    const w = a.events.find((x) => x.kind === 'weekend')!.id;
    assert.equal((await call('DELETE', `/v1/mod/calendar/${w}`, trainer.accessToken)).status, 200);
    assert.equal(((await call('GET', '/v1/calendar', anna.accessToken)).body as unknown as Cal).events.length, 1);
  });

  it('пуш накануне в 20:00 по часам потока, один раз', async () => {
    // поток в Алматы (UTC+5): 14 декабря 20:00 = 15:00 UTC; завтра (15-го) — «Встреча по стартапу, 07:00»
    pushes.length = 0;
    assert.equal(await runCalendarReminders(db, push, new Date('2026-12-14T14:59:00Z')), 0, 'рано');
    const n = await runCalendarReminders(db, push, new Date('2026-12-14T15:01:00Z'));
    assert.equal(n, 2, 'VP61 — Анне про стартап, VP62 — Борису про бадди');
    assert.deepEqual(pushes.find((p) => p.userId === anna.userId), { userId: anna.userId, title: 'Завтра в календаре', body: 'Встреча по стартапу, 07:00' });
    assert.equal(pushes.find((p) => p.userId === boris.userId)?.body, 'День бадди');
    assert.equal(await runCalendarReminders(db, push, new Date('2026-12-14T15:30:00Z')), 0, 'повтора нет');
  });

  it('программа по образцу: вставить с выбранного дня, номера потока подставляются; заменить; вернуть', async () => {
    const pre = await call('GET', `/v1/mod/streams/${s62}/calendar/program?start=2026-12-11`, trainer.accessToken);
    assert.equal(pre.status, 200);
    assert.equal(pre.body.count, 52);
    assert.equal(pre.body.endDate, '2027-03-28');
    assert.equal((await call('GET', `/v1/mod/streams/${s62}/calendar/program?start=2026-12-11`, mod.accessToken)).status, 404);
    const before = ((await call('GET', '/v1/calendar', boris.accessToken)).body as unknown as Cal).events;
    assert.equal(before.length, 1);

    const add = await call('POST', `/v1/mod/streams/${s62}/calendar/program`, trainer.accessToken, { startDate: '2026-12-11', mode: 'add' });
    assert.equal(add.status, 200, JSON.stringify(add.body));
    const ev = (add.body as unknown as Cal).events;
    assert.equal(ev.length, 53);
    const t = (title: string) => ev.find((e) => e.title === title);
    assert.deepEqual([t('I Weekend VP62')?.startDate, t('I Weekend VP62')?.endDate], ['2026-12-11', '2026-12-13']);
    assert.ok(t('Проводы VP61 на III Weekend'), 'предыдущий поток');
    assert.ok(t('Vector 63 · Part 1') && t('Vector 64 · Part 1'), 'следующие Vector');
    assert.equal(t('III Weekend VP62')?.startDate, '2027-03-19');
    assert.equal(ev.filter((e) => e.title === 'Встреча по стартапу')[0].startDate, '2026-12-14', 'стартап — в понедельник');

    const rep = await call('POST', `/v1/mod/streams/${s62}/calendar/program`, trainer.accessToken, { startDate: '2027-01-08', mode: 'replace' });
    assert.equal(rep.status, 200);
    assert.equal((rep.body as unknown as Cal).events.length, 52, 'старые события убраны');

    const back = await call('PUT', `/v1/mod/streams/${s62}/calendar`, trainer.accessToken, { events: before.map(({ kind, title, startDate, endDate, time }) => ({ kind, title, startDate, endDate, time })) });
    assert.equal(back.status, 200);
    assert.deepEqual((back.body as unknown as Cal).events.map((e) => e.title), ['День бадди']);
    assert.equal((await call('PUT', `/v1/mod/streams/${s62}/calendar`, anna.accessToken, { events: [] })).status, 404);
    assert.equal((await call('POST', `/v1/mod/streams/${s62}/calendar/program`, anna.accessToken, { startDate: '2027-01-08', mode: 'add' })).status, 404);
  });
});
