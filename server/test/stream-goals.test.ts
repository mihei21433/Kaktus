/** Глобальные цели потока: модератор настраивает, участник видит. */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Db, migrate, openDb } from '../src/db/index.js';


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

describe('Глобальные цели потока', () => {
  let owner: { accessToken: string; userId: string };
  let streamId: string;
  let code: string;
  let anna: { accessToken: string; userId: string };

  it('по умолчанию пять целей; участник видит их', async () => {
    owner = await login('+77095000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [owner.userId]);
    const s = await call('POST', '/v1/mod/streams', owner.accessToken, { name: 'Весна', requireApproval: false });
    streamId = s.body.id;
    code = s.body.code;
    anna = await login('+77095000001');
    await call('POST', '/v1/me/consent', anna.accessToken, { version: 'v1' });
    await call('POST', '/v1/me/join', anna.accessToken, { code });
    const g = await call('GET', `/v1/mod/streams/${streamId}/goals`, owner.accessToken);
    assert.deepEqual(g.body.goals.map((x: J) => x.title), ['Здоровье', 'Отношения', 'Финансы', 'Личный бренд', 'Вовлечение']);
    assert.equal(g.body.total, 1);
    assert.equal(g.body.allowCustomGoals, true);
    const st = await call('GET', '/v1/me/state', anna.accessToken);
    assert.equal(st.body.goals.length, 5);
    assert.ok(st.body.goals.every((x: J) => !x.hidden && x.editable && !x.required));
  });

  it('переименование, выключение, новая цель — доходят до участника; ответы сохраняются', async () => {
    const list = (await call('GET', `/v1/mod/streams/${streamId}/goals`, owner.accessToken)).body.goals;
    const health = list[0];
    const brand = list[3];
    const st0 = await call('GET', '/v1/me/state', anna.accessToken);
    const annaBrand = st0.body.goals.find((x: J) => x.title === 'Личный бренд');
    await call('PUT', `/v1/me/goals/${annaBrand.id}`, anna.accessToken, { result: '1000 подписчиков' });

    await call('PATCH', `/v1/mod/stream-goals/${health.id}`, owner.accessToken, { title: 'Здоровье и энергия', required: true, editable: false });
    await call('PATCH', `/v1/mod/stream-goals/${brand.id}`, owner.accessToken, { enabled: false });
    const r = await call('POST', `/v1/mod/streams/${streamId}/goals`, owner.accessToken, { title: 'Карьера', color: '#A97BFF', hint: 'Должность или доход' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.goals.length, 6);
    assert.equal(r.body.goals.find((x: J) => x.title === 'Личный бренд').filled, 1);

    const st = await call('GET', '/v1/me/state', anna.accessToken);
    const byTitle = Object.fromEntries(st.body.goals.map((x: J) => [x.title, x]));
    assert.ok(byTitle['Здоровье и энергия'].required);
    assert.equal(byTitle['Здоровье и энергия'].editable, false);
    assert.equal(byTitle['Личный бренд'].hidden, true);
    assert.equal(byTitle['Личный бренд'].result, '1000 подписчиков');
    assert.equal(byTitle['Карьера'].hint, 'Должность или доход');

    // результат «нельзя менять» — первый раз задать можно, потом нет
    const hId = byTitle['Здоровье и энергия'].id;
    assert.equal((await call('PUT', `/v1/me/goals/${hId}`, anna.accessToken, { result: 'Минус 5 кг' })).status, 200);
    assert.equal((await call('PUT', `/v1/me/goals/${hId}`, anna.accessToken, { result: 'Минус 2 кг' })).status, 403);
    assert.equal((await call('PUT', `/v1/me/goals/${hId}`, anna.accessToken, { result: 'Минус 5 кг', criteria: [{ id: 'c1', text: 'Вес 68', done: true }] })).status, 200);

    // включили обратно — ответ на месте
    await call('PATCH', `/v1/mod/stream-goals/${brand.id}`, owner.accessToken, { enabled: true });
    const st2 = await call('GET', '/v1/me/state', anna.accessToken);
    assert.equal(st2.body.goals.filter((x: J) => x.title === 'Личный бренд').length, 1);
    assert.equal(st2.body.goals.find((x: J) => x.title === 'Личный бренд').hidden, false);

    // новый участник получает только включённые цели
    await call('PATCH', `/v1/mod/stream-goals/${brand.id}`, owner.accessToken, { enabled: false });
    const boris = await login('+77095000002');
    await call('POST', '/v1/me/consent', boris.accessToken, { version: 'v1' });
    await call('POST', '/v1/me/join', boris.accessToken, { code });
    const sb = await call('GET', '/v1/me/state', boris.accessToken);
    assert.deepEqual(sb.body.goals.map((x: J) => x.title).sort(), ['Здоровье и энергия', 'Карьера', 'Отношения', 'Финансы', 'Вовлечение'].sort());
  });

  it('свои цели можно запретить; менять цели может только владелец', async () => {
    await call('PATCH', `/v1/mod/streams/${streamId}`, owner.accessToken, { allowCustomGoals: false });
    const st = await call('GET', '/v1/me/state', anna.accessToken);
    assert.equal(st.body.membership.stream.allowCustomGoals, false);
    assert.equal((await call('POST', '/v1/me/goals', anna.accessToken, { id: crypto.randomUUID(), title: 'Своя', result: 'Что-то' })).status, 403);
    await call('PATCH', `/v1/mod/streams/${streamId}`, owner.accessToken, { allowCustomGoals: true });
    assert.equal((await call('POST', '/v1/me/goals', anna.accessToken, { id: crypto.randomUUID(), title: 'Своя', result: 'Что-то' })).status, 200);

    const helper = await login('+77095000009');
    await call('POST', `/v1/mod/streams/${streamId}/team`, owner.accessToken, { contact: '+77095000009' });
    assert.equal((await call('GET', `/v1/mod/streams/${streamId}/goals`, helper.accessToken)).status, 200);
    assert.equal((await call('POST', `/v1/mod/streams/${streamId}/goals`, helper.accessToken, { title: 'X', color: '#000000' })).status, 403);
    const gid = (await call('GET', `/v1/mod/streams/${streamId}/goals`, owner.accessToken)).body.goals[0].id;
    assert.equal((await call('PATCH', `/v1/mod/stream-goals/${gid}`, helper.accessToken, { enabled: false })).status, 403);
    assert.equal((await call('PATCH', `/v1/mod/streams/${streamId}`, helper.accessToken, { allowCustomGoals: false })).status, 403);
    await db.query(`update stream_moderators set role = 'coordinator' where stream_id = $1 and user_id = $2`, [streamId, helper.userId]);
    assert.equal((await call('POST', `/v1/mod/streams/${streamId}/goals`, helper.accessToken, { title: 'X', color: '#000000' })).status, 200);
    assert.equal((await call('PATCH', `/v1/mod/stream-goals/${gid}`, helper.accessToken, { enabled: false })).status, 200);
    assert.equal((await call('POST', `/v1/mod/streams/${streamId}/goals`, owner.accessToken, { title: 'X', color: 'red' })).status, 400);
  });
});

describe('Сводная таблица индекса здоровья', () => {
  it('индекс по замерам, средний, не сдали, частые отклонения, напоминание', async () => {
    const owner = await login('+77096000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [owner.userId]);
    const s = await call('POST', '/v1/mod/streams', owner.accessToken, { name: 'Индекс', requireApproval: false });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date());
    const deadline = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date(Date.now() + 7 * 864e5));
    const mid = (await call('POST', `/v1/mod/streams/${s.body.id}/measurements`, owner.accessToken, { name: 'Осенний замер', deadline })).body.id;
    const people = [];
    for (const [phone, glucose] of [['+77096000001', 7.5], ['+77096000002', 5.2], ['+77096000003', null]] as const) {
      const u = await login(phone);
      await call('POST', '/v1/me/consent', u.accessToken, { version: 'v1' });
      await call('POST', '/v1/me/join', u.accessToken, { code: s.body.code });
      if (glucose !== null) {
        await call('PUT', `/v1/me/measurements/${mid}/values/glucose`, u.accessToken, { value: glucose });
        await call('POST', `/v1/me/measurements/${mid}/submit`, u.accessToken);
      }
      people.push(u);
    }
    const h = await call('GET', `/v1/mod/streams/${s.body.id}/health`, owner.accessToken);
    assert.equal(h.status, 200, JSON.stringify(h.body));
    assert.equal(h.body.rows.length, 3);
    assert.equal(h.body.currentId, mid);
    assert.equal(h.body.summary.total, 3);
    assert.equal(h.body.summary.notSubmitted, 1);
    const filled = h.body.rows.filter((r: J) => r.last !== null);
    assert.equal(filled.length, 2);
    assert.ok(filled.every((r: J) => typeof r.cells[mid] === 'number'));
    assert.equal(h.body.summary.avg, Math.round((filled[0].last + filled[1].last) / 2));
    assert.deepEqual(h.body.deviations.map((d: J) => [d.indicatorId, d.count, d.of]), [['glucose', 1, 2]]);
    // просмотр записан в журнал участника
    const log = await call('GET', '/v1/me/access-log', people[0].accessToken);
    assert.equal(log.body[0].kind, 'index');

    const r = await call('POST', `/v1/mod/streams/${s.body.id}/remind-measurement`, owner.accessToken);
    assert.equal(r.body.sent, 1);
    const stranger = await login('+77096000009');
    await db.query('update users set is_moderator = true where id = $1', [stranger.userId]);
    assert.equal((await call('GET', `/v1/mod/streams/${s.body.id}/health`, stranger.accessToken)).status, 404);
  });
});

describe('Выгрузка потока в Excel', () => {
  it('ссылка на 10 минут, файл с листами, запись в журналы, чужой поток недоступен', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const owner = await login('+77097000000');
    await db.query(`update users set is_moderator = true, platform_role = 'trainer' where id = $1`, [owner.userId]);
    const s = await call('POST', '/v1/mod/streams', owner.accessToken, { name: 'Экспорт «Весна»', requireApproval: false });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date());
    const u = await call('POST', '/v1/auth/join', undefined, { streamCode: s.body.code, firstName: 'Анна', lastName: 'Смирнова', phone: '87077770000', consentVersion: 'v1' });
    await call('PUT', `/v1/me/steps/${today}`, u.body.accessToken, { count: 8000 });
    await call('PUT', `/v1/me/statements/${today}`, u.body.accessToken, { text: 'Сегодня бегаю 3 км' });

    const link = await call('POST', `/v1/mod/streams/${s.body.id}/export-link`, owner.accessToken);
    assert.match(link.body.url, /^\/v1\/files\/export\//);
    const file = await app.inject({ method: 'GET', url: link.body.url });
    assert.equal(file.statusCode, 200, file.body);
    assert.match(String(file.headers['content-type']), /spreadsheetml/);
    assert.match(decodeURIComponent(String(file.headers['content-disposition'])), /Кактус — Экспорт Весна — \d{4}-\d\d-\d\d\.xlsx/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.rawPayload as unknown as ArrayBuffer);
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['Участники', 'Задачи', 'Шаги', 'Физнормативы', 'Заявления', 'Анализы', 'Индекс здоровья']);
    assert.equal(wb.getWorksheet('Участники')!.getRow(2).getCell(1).value, 'Анна Смирнова');
    assert.equal(wb.getWorksheet('Участники')!.getRow(2).getCell(2).value, '+77077770000');
    assert.equal(wb.getWorksheet('Шаги')!.getRow(2).getCell(3).value, 8000);
    assert.equal(wb.getWorksheet('Заявления')!.getRow(2).getCell(3).value, 'Сегодня бегаю 3 км');
    assert.equal((await call('GET', '/v1/me/access-log', u.body.accessToken)).body[0].kind, 'export');

    assert.equal((await app.inject({ method: 'GET', url: '/v1/files/export/плохой' })).statusCode, 403);
    // участник (не модератор) выгрузку получить не может
    assert.equal((await call('POST', `/v1/mod/streams/${s.body.id}/export-link`, u.body.accessToken)).status, 403);
  });
});
