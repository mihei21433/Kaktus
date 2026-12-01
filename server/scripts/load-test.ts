/**
 * Нагрузочная проверка на большой базе: 3 потока × 150 участников, 60 дней истории, 2 замера анализов.
 * Меряет время ответа ключевых экранов (медиана из 5) и 100 одновременных «Сегодня» участников.
 * Запуск (только на отдельной пустой базе — скрипт её заполняет!):
 *   LOAD_DATABASE_URL=postgres://postgres@127.0.0.1:5433/kaktus_load npx tsx scripts/load-test.ts
 */
import { buildApp } from '../src/app.js';
import { CATALOG } from '../src/analyses/catalog.js';
import { AuthService } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { migrate, openDb } from '../src/db/index.js';
import { runDigest } from '../src/digest.js';
import { buildStreamWorkbook } from '../src/export.js';
import { addDays, todayIn } from '../src/lib/time.js';

const url = process.env.LOAD_DATABASE_URL;
if (!url) throw new Error('Укажите LOAD_DATABASE_URL — отдельную пустую базу');
const STREAMS = 3;
const PER_STREAM = Number(process.env.PER_STREAM ?? 150);
const DAYS = 60;

const db = await openDb({ url });
await migrate(db);
const cfg = loadConfig({ NODE_ENV: 'test', DEV_RETURN_CODES: 'true' });
const app = await buildApp(db, cfg, { logger: false, messenger: { sendSms: async () => {}, sendEmail: async () => {} }, push: { notifyUser: async () => {} } });
const auth = new AuthService(db, cfg, { sendSms: async () => {}, sendEmail: async () => {} });
const token = async (userId: string) => (await auth.issueFor(db, userId)).accessToken;
const today = todayIn('Asia/Almaty');
const start = addDays(today, -DAYS);

async function call(method: string, path: string, tok: string, body?: unknown) {
  const r = await app.inject({ method: method as 'GET', url: `/v1${path}`, headers: { authorization: `Bearer ${tok}` }, payload: body as string });
  if (r.statusCode >= 400) throw new Error(`${method} ${path} → ${r.statusCode} ${r.body.slice(0, 200)}`);
  return r;
}

console.log(`Заполняем базу: ${STREAMS} потока × ${PER_STREAM} участников × ${DAYS} дней…`);
const t0 = Date.now();
const [trainer] = await db.query<{ id: string }>(`insert into users (phone, name, is_moderator, platform_role) values ('+77130000000', 'Тренер', true, 'trainer') returning id`);
const tt = await token(trainer.id);
const streamIds: string[] = [];
for (let s = 0; s < STREAMS; s++) {
  const r = await call('POST', '/mod/streams', tt, { name: `Поток ${s + 1}`, durationDays: 90, requireApproval: true, startDate: start });
  const id = r.json().id as string;
  streamIds.push(id);
  await db.query(
    `with u as (
       insert into users (phone, name, first_name, consent_version, consent_accepted_at, profile_completed, sex)
       select '+7714' || lpad(($1 * 100000 + g)::text, 7, '0'), 'Участник ' || $1 || '-' || g, 'Участник', 'v1', now(), true, case when g % 2 = 0 then 'female' else 'male' end
       from generate_series(1, $2) g returning id)
     insert into memberships (stream_id, user_id, status, requested_at, decided_at)
     select $3, u.id, 'approved', now() - interval '${DAYS} days', now() - interval '${DAYS} days' from u`,
    [s, PER_STREAM, id],
  );
  // 10 заявок ждут решения
  await db.query(
    `with u as (insert into users (phone, name, consent_version) select '+7715' || lpad(($1 * 1000 + g)::text, 7, '0'), 'Заявка ' || g, 'v1' from generate_series(1, 10) g returning id)
     insert into memberships (stream_id, user_id, status) select $2, u.id, 'pending' from u`,
    [s, id],
  );
  await db.query(
    `insert into goals (id, membership_id, title, color, hint, position, stream_goal_id, result)
     select gen_random_uuid(), m.id, sg.title, sg.color, sg.hint, sg.position, sg.id, case when random() < 0.8 then 'Результат' else '' end
     from memberships m join stream_goals sg on sg.stream_id = m.stream_id and sg.enabled where m.stream_id = $1 and m.status = 'approved'`,
    [id],
  );
}
const ms = await db.query<{ id: string; stream_id: string; user_id: string }>(`select id, stream_id, user_id from memberships where status = 'approved'`);
await db.query(
  `insert into tasks (id, membership_id, goal_id, text, date, repeat_daily, from_moderator, created_at)
   select gen_random_uuid(), m.id, (select g.id from goals g where g.membership_id = m.id order by position limit 1), 'Задача ' || n, $1::date, true, n = 4, now() - interval '${DAYS} days'
   from memberships m, generate_series(1, 4) n where m.status = 'approved'`,
  [start],
);
await db.query(
  `insert into task_completions (task_id, date, done)
   select t.id, d::date, true from tasks t, generate_series($1::date, $2::date, interval '1 day') d where random() < 0.7`,
  [start, today],
);
await db.query(
  `insert into statements (membership_id, date, text)
   select m.id, d::date, 'Сегодня иду к цели, настрой хороший' from memberships m, generate_series($1::date, $2::date, interval '1 day') d
   where m.status = 'approved' and random() < 0.8`,
  [start, today],
);
await db.query(
  `insert into steps (membership_id, date, count)
   select m.id, d::date, (3000 + random() * 11000)::int from memberships m, generate_series($1::date, $2::date, interval '1 day') d
   where m.status = 'approved' and random() < 0.9`,
  [start, today],
);
await db.query(
  `insert into fitness (membership_id, date, norm_id, value)
   select m.id, d::date, n, (20 + random() * 80)::int from memberships m, generate_series($1::date, $2::date, interval '7 day') d, unnest(array['plank','squats']) n
   where m.status = 'approved'`,
  [start, today],
);
const indicatorIds = CATALOG.map((c) => c.id);
for (const sid of streamIds) {
  const [closed] = await db.query<{ id: string }>(`insert into measurements (stream_id, name, opens_on, deadline, closed_at) values ($1, 'Старт', $2, $3, now() - interval '40 days') returning id`, [sid, start, addDays(start, 14)]);
  const [open] = await db.query<{ id: string }>(`insert into measurements (stream_id, name, opens_on, deadline) values ($1, 'Финиш', $2, $3) returning id`, [sid, addDays(today, -5), addDays(today, 2)]);
  for (const [mid, share] of [[closed.id, 1], [open.id, 0.5]] as const) {
    await db.query(
      `insert into measurement_results (membership_id, measurement_id) select m.id, $2 from memberships m where m.stream_id = $1 and m.status = 'approved' and random() < $3`,
      [sid, mid, share],
    );
    await db.query(
      `insert into analysis_values (membership_id, measurement_id, indicator_id, value)
       select r.membership_id, $1, i, round((1 + random() * 99)::numeric, 1) from measurement_results r, unnest($2::text[]) i where r.measurement_id = $1`,
      [mid, indicatorIds],
    );
  }
}
const [{ rows }] = await db.query<{ rows: number }>(
  `select (select count(*) from task_completions) + (select count(*) from statements) + (select count(*) from steps) + (select count(*) from analysis_values) + (select count(*) from fitness) as rows`,
);
console.log(`Готово за ${((Date.now() - t0) / 1000).toFixed(0)} с: участников ${ms.length}, записей в истории ${Number(rows).toLocaleString('ru')}\n`);

/* ---------- Замеры ---------- */
async function timeIt(name: string, fn: () => Promise<unknown>, n = 5) {
  await fn(); // прогрев
  const times: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = performance.now();
    await fn();
    times.push(performance.now() - s);
  }
  times.sort((a, b) => a - b);
  const med = times[Math.floor(n / 2)];
  console.log(`${name.padEnd(46)} ${med.toFixed(0).padStart(6)} мс${med > 1000 ? '  ← медленно' : ''}`);
  return med;
}

const s1 = streamIds[0];
const member = ms.find((m) => m.stream_id === s1)!;
const pt = await token(member.user_id);
const results: Record<string, number> = {};
const add = async (name: string, fn: () => Promise<unknown>) => (results[name] = await timeIt(name, fn));

await add('Тренер: список потоков', () => call('GET', '/mod/streams', tt));
await add('Тренер: обзор (вкладка «Потоки»)', () => call('GET', '/mod/overview', tt));
await add('Тренер: сводка по потокам', () => call('GET', '/mod/summary', tt));
await add('Тренер: кому написать (все потоки)', () => call('GET', '/mod/attention', tt));
await add('Тренер: кому написать (один поток)', () => call('GET', `/mod/attention?streamId=${s1}`, tt));
await add('Тренер: заявки', () => call('GET', '/mod/requests', tt));
await add('Тренер: участники потока', () => call('GET', `/mod/streams/${s1}/members`, tt));
await add('Тренер: досье участника', () => call('GET', `/mod/members/${member.id}`, tt));
await add('Тренер: анализы участника', () => call('GET', `/mod/members/${member.id}/analyses`, tt));
await add('Тренер: таблица индекса здоровья', () => call('GET', `/mod/streams/${s1}/health`, tt));
await add('Тренер: выгрузка потока в Excel', () => buildStreamWorkbook(db, s1), 3);
await add('Участник: «Сегодня» (всё состояние)', () => call('GET', '/me/state', pt));
await add('Участник: анализы', () => call('GET', '/me/analyses', pt));
await db.query(`update users set digest_time = to_char(now() at time zone 'Asia/Almaty', 'HH24:MI') where id = $1`, [trainer.id]);
await add('Утренняя сводка (рассылка всем)', async () => {
  await db.query('delete from digest_log');
  await runDigest(db, { notifyUser: async () => {} } as never);
}, 3);

// Одновременная нагрузка: 100 участников открывают приложение в одну секунду
const tokens = await Promise.all(ms.slice(0, 100).map((m) => token(m.user_id)));
const s = performance.now();
const lat = await Promise.all(
  tokens.map(async (t) => {
    const a = performance.now();
    await call('GET', '/me/state', t);
    return performance.now() - a;
  }),
);
lat.sort((a, b) => a - b);
console.log(`\n100 участников одновременно: все за ${(performance.now() - s).toFixed(0)} мс, медиана ${lat[49].toFixed(0)} мс, самый долгий ${lat[99].toFixed(0)} мс`);

await app.close();
await db.close();
