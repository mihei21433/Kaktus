/**
 * Матрица доступа: каждый закрытый адрес вызываем от имени тех, у кого доступа быть не должно —
 * без входа, участник, участник другого потока, координатор чужого потока, убранный из команды модератор.
 * Ждём отказ (401/403/404) и проверяем, что данные не изменились. Затем — что своя команда доступ имеет.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { buildApp, redactUrl } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';
import { addDays, todayIn } from '../src/lib/time.js';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const today = todayIn('Asia/Almaty');
const uploads = mkdtempSync(path.join(tmpdir(), 'kaktus-matrix-'));
const jpeg = readFileSync(new URL('./fixtures/blank-photo.jpg', import.meta.url));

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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
async function call(method: string, url: string, token?: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.inject({ method: method as 'GET', url, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, payload: body as string });
  let json: J = {};
  try {
    json = res.json();
  } catch {}
  return { status: res.statusCode, body: json };
}
type Who = { accessToken: string; userId: string };
async function login(target: string): Promise<Who> {
  const r = await call('POST', '/v1/auth/request-code', undefined, { channel: 'sms', target });
  return (await call('POST', '/v1/auth/verify', undefined, { channel: 'sms', target, code: r.body.devCode })).body;
}
async function participant(phone: string, code: string) {
  const u = await login(phone);
  await call('POST', '/v1/me/consent', u.accessToken, { version: 'v1' });
  assert.equal((await call('POST', '/v1/me/join', u.accessToken, { code })).status, 200);
  await call('PUT', '/v1/me/sex', u.accessToken, { sex: 'female' });
  return u;
}

describe('Матрица доступа', () => {
  let trainerA: Who, mod: Who, removed: Who, anna: Who, trainerB: Who, outsider: Who, olga: Who;
  const ids: Record<string, string> = {};

  it('подготовка: два потока, команды, участницы с данными', async () => {
    trainerA = await login('+77120000001');
    trainerB = await login('+77120000002');
    for (const t of [trainerA, trainerB]) await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [t.userId]);
    const s1 = (await call('POST', '/v1/mod/streams', trainerA.accessToken, { name: 'Первый', requireApproval: true })).body;
    const s2 = (await call('POST', '/v1/mod/streams', trainerB.accessToken, { name: 'Второй', requireApproval: false })).body;
    ids.s1 = s1.id;
    ids.s2 = s2.id;
    await call('POST', `/v1/mod/streams/${s1.id}/team`, trainerA.accessToken, { contact: '+77120000003' });
    await call('POST', `/v1/mod/streams/${s1.id}/team`, trainerA.accessToken, { contact: '+77120000004' });
    await call('POST', `/v1/mod/streams/${s2.id}/team`, trainerB.accessToken, { contact: '+77120000005', role: 'coordinator' });
    mod = await login('+77120000003');
    removed = await login('+77120000004');
    outsider = await login('+77120000005');
    // «Убранный» успел войти, потом его убрали — его вход ещё действует, но доступа быть не должно
    assert.equal((await call('DELETE', `/v1/mod/streams/${s1.id}/team/${removed.userId}`, trainerA.accessToken)).status, 200);
    // ставим порог одобрения: Анна — заявка, одобряем
    anna = await participant('+77120000011', s1.code);
    const [m] = await db.query<{ id: string }>('select id from memberships where user_id = $1', [anna.userId]);
    ids.mid = m.id;
    assert.equal((await call('POST', `/v1/mod/memberships/${m.id}/approve`, trainerA.accessToken)).status, 200);
    olga = await participant('+77120000012', s2.code);
    const [m2] = await db.query<{ id: string }>('select id from memberships where user_id = $1', [olga.userId]);
    ids.mid2 = m2.id;

    // данные Анны
    const st = (await call('GET', '/v1/me/state', anna.accessToken)).body;
    ids.goal = st.goals[0].id;
    ids.task = randomUUID();
    assert.equal((await call('POST', '/v1/mod/members/' + m.id + '/tasks', mod.accessToken, { id: ids.task, goalId: ids.goal, text: 'Задача', date: today })).status, 200);
    ids.ownTask = randomUUID();
    assert.equal((await call('POST', '/v1/me/tasks', anna.accessToken, { id: ids.ownTask, goalId: ids.goal, text: 'Своя', date: today })).status, 200);
    ids.interim = randomUUID();
    assert.equal((await call('POST', '/v1/me/interim', anna.accessToken, { id: ids.interim, goalId: ids.goal, horizon: 'week', text: 'Неделя', target: 5 })).status, 200);
    assert.equal((await call('PUT', `/v1/me/statements/${today}`, anna.accessToken, { text: 'Сегодня иду к цели' })).status, 200);
    ids.meas = (await call('POST', `/v1/mod/streams/${s1.id}/measurements`, trainerA.accessToken, { name: 'Старт', deadline: addDays(today, 7) })).body.id;
    const up = await call('POST', `/v1/me/measurements/${ids.meas}/blanks`, anna.accessToken, jpeg, { 'content-type': 'image/jpeg' });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    ids.blank = up.body.id;
    ids.sgoal = (await call('GET', `/v1/mod/streams/${s1.id}/goals`, trainerA.accessToken)).body.goals[0].id;
    const hz = await call('POST', `/v1/mod/streams/${s1.id}/horizons`, trainerA.accessToken, { name: 'Спринт', days: 14 });
    ids.horizon = (Array.isArray(hz.body) ? hz.body : hz.body.horizons).find((h: J) => h.name === 'Спринт').id;
    ids.trainerA = trainerA.userId;
    ids.mod = mod.userId;
  });

  /** Адреса потока «Первый» и его участницы. */
  const modRoutes = (): [string, string, unknown?][] => [
    ['GET', `/v1/mod/streams/${ids.s1}`],
    ['PATCH', `/v1/mod/streams/${ids.s1}`, { name: 'Взломан' }],
    ['POST', `/v1/mod/streams/${ids.s1}/new-code`],
    ['PUT', `/v1/mod/streams/${ids.s1}/norms`, { norms: [] }],
    ['GET', `/v1/mod/streams/${ids.s1}/memberships`],
    ['POST', `/v1/mod/memberships/${ids.mid}/block`],
    ['GET', `/v1/mod/streams/${ids.s1}/members`],
    ['GET', `/v1/mod/members/${ids.mid}`],
    ['GET', `/v1/mod/members/${ids.mid}/statements/${today}/audio-link`],
    ['POST', `/v1/mod/members/${ids.mid}/tasks`, { id: randomUUID(), goalId: ids.goal, text: 'Чужая', date: today }],
    ['POST', `/v1/mod/members/${ids.mid}/login-code`],
    ['POST', `/v1/mod/members/${ids.mid}/contacted`],
    ['GET', `/v1/mod/members/${ids.mid}/analyses`],
    ['GET', `/v1/mod/members/${ids.mid}/blanks/${ids.blank}/link`],
    ['GET', `/v1/mod/streams/${ids.s1}/broadcasts`],
    ['POST', `/v1/mod/streams/${ids.s1}/broadcasts`, { text: 'Спам' }],
    ['GET', `/v1/mod/streams/${ids.s1}/team`],
    ['POST', `/v1/mod/streams/${ids.s1}/team`, { name: 'Чужак' }],
    ['POST', `/v1/mod/streams/${ids.s1}/team/${ids.mod}/login-code`],
    ['DELETE', `/v1/mod/streams/${ids.s1}/team/${ids.mod}`],
    ['GET', `/v1/mod/streams/${ids.s1}/measurements`],
    ['POST', `/v1/mod/streams/${ids.s1}/measurements`, { name: 'Чужой', deadline: addDays(today, 7) }],
    ['POST', `/v1/mod/measurements/${ids.meas}/close`],
    ['GET', `/v1/mod/streams/${ids.s1}/indicators`],
    ['PUT', `/v1/mod/streams/${ids.s1}/indicators/ldh`, { off: true }],
    ['DELETE', `/v1/mod/streams/${ids.s1}/indicators/ldh`],
    ['GET', `/v1/mod/streams/${ids.s1}/health`],
    ['POST', `/v1/mod/streams/${ids.s1}/remind-measurement`],
    ['POST', `/v1/mod/streams/${ids.s1}/export-link`],
    ['GET', `/v1/mod/attention?streamId=${ids.s1}`],
    ['GET', `/v1/mod/streams/${ids.s1}/horizons`],
    ['POST', `/v1/mod/streams/${ids.s1}/horizons`, { name: 'Чужой', days: 3 }],
    ['PATCH', `/v1/mod/streams/${ids.s1}/horizons/${ids.horizon}`, { enabled: false }],
    ['DELETE', `/v1/mod/streams/${ids.s1}/horizons/${ids.horizon}`],
    ['POST', `/v1/mod/streams/${ids.s1}/template`],
    ['POST', `/v1/mod/streams/${ids.s1}/apply-template`],
    ['GET', `/v1/mod/streams/${ids.s1}/goals`],
    ['POST', `/v1/mod/streams/${ids.s1}/goals`, { title: 'Чужая', color: '#000000' }],
    ['PATCH', `/v1/mod/stream-goals/${ids.sgoal}`, { enabled: false }],
  ];

  const ownerOnly = (): [string, string, unknown?][] => [
    ['GET', '/v1/mod/trainers'],
    ['POST', '/v1/mod/trainers', { name: 'Самозванец' }],
    ['POST', `/v1/mod/trainers/${ids.trainerA}/login-code`],
    ['DELETE', `/v1/mod/trainers/${ids.trainerA}`],
  ];

  const denied = (s: number) => s === 401 || s === 403 || s === 404;

  it('чужие не получают доступа ни к одному адресу потока', async () => {
    const strangers: [string, string | undefined][] = [
      ['без входа', undefined],
      ['участница потока', anna.accessToken],
      ['участница другого потока', olga.accessToken],
      ['координатор чужого потока', outsider.accessToken],
      ['убранный модератор', removed.accessToken],
    ];
    const leaks: string[] = [];
    for (const [who, token] of strangers)
      for (const [method, url, body] of [...modRoutes(), ...ownerOnly()]) {
        const r = await call(method, url, token, body);
        if (!denied(r.status)) leaks.push(`${who}: ${method} ${url} → ${r.status}`);
      }
    assert.deepEqual(leaks, []);
    // ничего не изменилось
    const s = (await call('GET', `/v1/mod/streams/${ids.s1}`, trainerA.accessToken)).body;
    assert.equal(s.name, 'Первый');
    assert.equal((await call('GET', `/v1/mod/streams/${ids.s1}/team`, trainerA.accessToken)).body.members.length, 2);
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from access_log where membership_id = $1`, [ids.mid]);
    assert.equal(n, 0, 'чужие просмотры не должны попадать в журнал — их не было');
  });

  it('модератор и тренер не назначают тренеров; координатор чужого потока не видит «Первый» в списках', async () => {
    for (const t of [mod.accessToken, trainerA.accessToken]) for (const [m, u, b] of ownerOnly()) assert.ok(denied((await call(m, u, t, b)).status), `${m} ${u}`);
    for (const url of ['/v1/mod/streams', '/v1/mod/overview', '/v1/mod/summary', '/v1/mod/requests', '/v1/mod/attention']) {
      const body = JSON.stringify((await call('GET', url, outsider.accessToken)).body);
      assert.ok(!body.includes(ids.s1) && !body.includes('Первый') && !body.includes(ids.mid), `${url} показывает чужой поток`);
    }
  });

  it('участница не трогает чужие задачи, цели, бланки, заявления', async () => {
    const t = olga.accessToken;
    const routes: [string, string, unknown?][] = [
      ['PUT', `/v1/me/tasks/${ids.ownTask}/completions/${today}`, { done: true }],
      ['DELETE', `/v1/me/tasks/${ids.ownTask}`],
      ['PUT', `/v1/me/goals/${ids.goal}`, { result: 'Чужое' }],
      ['PUT', `/v1/me/interim/${ids.interim}`, { progress: 5 }],
      ['GET', `/v1/me/blanks/${ids.blank}/link`],
      ['DELETE', `/v1/me/blanks/${ids.blank}`],
      ['POST', `/v1/me/measurements/${ids.meas}/blanks`, jpeg],
      ['PUT', `/v1/me/measurements/${ids.meas}/values/glucose`, { value: 5 }],
      ['POST', '/v1/me/tasks', { id: randomUUID(), goalId: ids.goal, text: 'Подброс', date: today }],
    ];
    for (const [m, u, b] of routes) {
      const r = await call(m, u, t, b, b === jpeg ? { 'content-type': 'image/jpeg' } : {});
      assert.ok(denied(r.status), `${m} ${u} → ${r.status}`);
    }
    // клиентский id чужой задачи не перезаписывает её
    await call('POST', '/v1/me/tasks', t, { id: ids.ownTask, goalId: (await call('GET', '/v1/me/state', t)).body.goals[0].id, text: 'Подмена', date: today });
    const [task] = await db.query<{ text: string; membership_id: string }>('select text, membership_id from tasks where id = $1', [ids.ownTask]);
    assert.deepEqual(task, { text: 'Своя', membership_id: ids.mid });
    const st = (await call('GET', '/v1/me/state', anna.accessToken)).body;
    assert.equal(st.goals[0].result, '');
  });

  it('ссылки на файлы: нельзя войти ссылкой, нельзя подменить тип ссылки', async () => {
    const link = (await call('GET', `/v1/me/blanks/${ids.blank}/link`, anna.accessToken)).body.url as string;
    const token = link.split('/').pop()!;
    assert.equal((await call('GET', '/v1/me/state', token)).status, 401);
    assert.equal((await call('GET', `/v1/audio/${token}`)).status, 403);
    assert.equal((await call('GET', `/v1/files/export/${token}`)).status, 403);
    assert.equal((await call('GET', `/v1/files/blank/${token}x`)).status, 403);
    assert.equal((await call('GET', '/v1/files/avatar/..%2F..%2Fetc%2Fpasswd')).status, 404);
    // токены ссылок не попадают в журнал сервера
    assert.equal(redactUrl(link), '/v1/files/blank/***');
    assert.equal(redactUrl('/v1/audio/abc.def?x=1'), '/v1/audio/***?x=1');
    assert.equal(redactUrl('/v1/me/state'), '/v1/me/state');
    // ссылка на выгрузку, выданная модератору, перестаёт работать, когда его убрали из команды
    const ex = (await call('POST', `/v1/mod/streams/${ids.s1}/export-link`, mod.accessToken)).body.url as string;
    await call('DELETE', `/v1/mod/streams/${ids.s1}/team/${ids.mod}`, trainerA.accessToken);
    assert.equal((await call('GET', ex)).status, 403);
  });

  it('своя команда доступ имеет (проверка, что матрица не «всё запрещает»)', async () => {
    const reads = modRoutes().filter(([m, u]) => m === 'GET' && !u.includes('audio-link')); // у Анны нет голосового — там честный 404
    for (const [m, u] of reads) {
      const r = await call(m, u, trainerA.accessToken);
      assert.ok(r.status === 200, `${m} ${u} → ${r.status}`);
    }
    // тренер B видит «Первый» (тренер видит все потоки), но не может назначать тренеров
    assert.equal((await call('GET', `/v1/mod/streams/${ids.s1}/members`, trainerB.accessToken)).status, 200);
  });
});
