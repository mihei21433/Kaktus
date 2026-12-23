/**
 * Проверка нагрузки (кнопка владельца «Проверка нагрузки»).
 * 1) Создаёт скрытые потоки «Нагрузка N» (is_test) с тестовыми участниками и командой — настоящие люди их не видят.
 * 2) Запускает отдельный процесс (load-test-runner.js), который изображает работу людей через API этого же сервера.
 * 3) Всё время замеряет процессор, память и диск сервера.
 * 4) В конце (или по кнопке «Остановить», или после перезапуска сервера) удаляет все тестовые потоки, людей и файлы.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, rm, statfs, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SignJWT } from 'jose';

import type { Config } from './config.js';
import type { Db } from './db/index.js';
import type { FileStore } from './files.js';
import { addDays, todayIn } from './lib/time.js';
import { createStream, seedMemberGoals } from './streams.js';

export type LoadParams = { streams: number; perStream: number; minutes: number };
export const DEFAULT_PARAMS: LoadParams = { streams: 5, perStream: 30, minutes: 8 };
const TZ = 'Asia/Almaty';

type Sample = { t: number; cpu: number; memUsedPct: number; memAvailMb: number; load1: number; appMb: number };

let current: { token: string; child: ChildProcess | null; timer: NodeJS.Timeout | null; stopping: boolean } | null = null;

/** Запросы проверки идут мимо ограничения частоты (иначе 150 «людей» с одного адреса упрутся в него). */
export function isLoadTestRequest(header: unknown): boolean {
  return !!current && typeof header === 'string' && header.length > 20 && header === current.token;
}

async function memInfo(): Promise<{ totalMb: number; availMb: number }> {
  try {
    const t = await readFile('/proc/meminfo', 'utf8');
    const kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(t)?.[1] ?? 0);
    return { totalMb: Math.round(kb('MemTotal') / 1024), availMb: Math.round(kb('MemAvailable') / 1024) };
  } catch {
    return { totalMb: Math.round(os.totalmem() / 1048576), availMb: Math.round(os.freemem() / 1048576) };
  }
}

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    idle += c.times.idle;
    total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
  }
  return { idle, total };
}

async function diskInfo(dir: string) {
  try {
    const s = await statfs(dir);
    return { totalGb: +((s.blocks * s.bsize) / 1e9).toFixed(1), freeGb: +((s.bavail * s.bsize) / 1e9).toFixed(1) };
  } catch {
    return null;
  }
}

async function save(db: Db, fields: Record<string, unknown>) {
  const keys = Object.keys(fields);
  await db.query(
    `update load_test set ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() where id = 1`,
    keys.map((k) => (fields[k] !== null && typeof fields[k] === 'object' && !Array.isArray(fields[k]) ? JSON.stringify(fields[k]) : fields[k])),
  );
}

export async function loadTestStatus(db: Db) {
  const [r] = await db.query<{ status: string; params: LoadParams; progress: unknown; result: unknown; started_at: Date | null; finished_at: Date | null }>(
    'select status, params, progress, result, started_at, finished_at from load_test where id = 1',
  );
  return r ? { status: r.status, params: r.params, progress: r.progress, result: r.result, startedAt: r.started_at, finishedAt: r.finished_at } : { status: 'idle', params: DEFAULT_PARAMS };
}

/** Удалить всё тестовое: потоки is_test (с участниками, заявлениями, файлами) и тестовых людей. */
export async function cleanupLoadTest(db: Db, files: FileStore) {
  const members = await db.query<{ id: string }>('select m.id from memberships m join streams s on s.id = m.stream_id where s.is_test');
  const [lt] = await db.query<{ user_ids: string[] }>('select user_ids from load_test where id = 1');
  await db.query('delete from streams where is_test');
  for (const m of members) await files.removeMembership(m.id);
  if (lt?.user_ids?.length) await db.query('delete from users where id = any($1::uuid[])', [lt.user_ids]);
  return members.length;
}

/** После перезапуска сервера: незаконченная проверка — убрать за ней. */
export async function recoverLoadTest(db: Db, files: FileStore) {
  const [r] = await db.query<{ status: string }>('select status from load_test where id = 1');
  if (r && (r.status === 'preparing' || r.status === 'running' || r.status === 'cleaning')) {
    await cleanupLoadTest(db, files);
    await save(db, { status: 'failed', finished_at: new Date(), user_ids: [], progress: { note: 'Сервер перезапустился во время проверки — тестовые данные удалены' } });
  }
}

/** Тестовые данные: потоки, участники (с историей за 14 дней), координатор и модератор в каждом потоке. */
async function prepare(db: Db, ownerId: string, p: LoadParams) {
  const today = todayIn(TZ);
  const userIds: string[] = [];
  const streams: { id: string; measurementId: string; members: { userId: string; membershipId: string; taskIds: string[] }[]; team: string[] }[] = [];
  const newUser = async (name: string, moderator: boolean) => {
    const [first, last] = name.split(' ');
    const [u] = await db.query<{ id: string }>(
      `insert into users (name, first_name, last_name, consent_version, consent_accepted_at, is_moderator, profile_completed, about, contract, contract_accepted_at, sex, mod_terms_version, mod_terms_accepted_at, digest_enabled)
       values ($1, $2, $3, (select consent_version from users where id = $5), now(), $4, true, 'Проверка нагрузки', 'Проверка нагрузки', now(), 'female',
               (select mod_terms_version from users where id = $5), now(), false) returning id`,
      [name, first, last ?? '', moderator, ownerId],
    );
    userIds.push(u.id);
    return u.id;
  };
  for (let s = 0; s < p.streams; s++) {
    const st = await createStream(db, { name: `Нагрузка ${s + 1}`, ownerId, startDate: addDays(today, -14), durationDays: 90, requireApproval: false });
    await db.query(`update streams set is_test = true, makeover_start = $2, modules = $3 where id = $1`, [
      st.id,
      addDays(today, -1),
      JSON.stringify({ statements: true, steps: true, analyses: true, goals: true, ai: false, rating: true, blog: true }),
    ]);
    const [ms] = await db.query<{ id: string }>(`insert into measurements (stream_id, name, opens_on, deadline) values ($1, 'Проверка', $2, $3) returning id`, [st.id, addDays(today, -1), addDays(today, 7)]);
    const team: string[] = [];
    for (const role of ['coordinator', 'moderator']) {
      const id = await newUser(`Команда${s + 1} ${role}`, true);
      await db.query('insert into stream_moderators (stream_id, user_id, role, added_by) values ($1, $2, $3, $4)', [st.id, id, role, ownerId]);
      team.push(id);
    }
    const members = [];
    for (let i = 0; i < p.perStream; i++) {
      const userId = await newUser(`Тест${i + 1} Нагрузка${s + 1}`, false);
      const [m] = await db.query<{ id: string }>(`insert into memberships (stream_id, user_id, status, decided_at) values ($1, $2, 'approved', now()) returning id`, [st.id, userId]);
      await seedMemberGoals(db, m.id, st.id);
      const goals = await db.query<{ id: string }>('select id from goals where membership_id = $1 order by position', [m.id]);
      const taskIds: string[] = [];
      for (let t = 0; t < 3 && goals.length; t++) {
        const [task] = await db.query<{ id: string }>(
          `insert into tasks (id, membership_id, goal_id, text, date, repeat_daily) values (gen_random_uuid(), $1, $2, $3, $4, true) returning id`,
          [m.id, goals[t % goals.length].id, ['Выпить 2 литра воды', 'Зарядка 15 минут', 'Прочитать 10 страниц'][t], addDays(today, -14)],
        );
        taskIds.push(task.id);
        await db.query(`insert into task_completions (task_id, date, done) select $1, d::date, true from generate_series($2::date, $3::date, '1 day') d where random() < 0.7`, [
          task.id,
          addDays(today, -14),
          addDays(today, -1),
        ]);
      }
      await db.query(`insert into statements (membership_id, date, text) select $1, d::date, 'Проверка нагрузки: я выбираю действовать.' from generate_series($2::date, $3::date, '1 day') d`, [
        m.id,
        addDays(today, -14),
        addDays(today, -1),
      ]);
      await db.query(`insert into steps (membership_id, date, count, source) select $1, d::date, (4000 + random() * 9000)::int, 'health_connect' from generate_series($2::date, $3::date, '1 day') d`, [
        m.id,
        addDays(today, -14),
        addDays(today, -1),
      ]);
      await db.query(`insert into makeover_profiles (membership_id, photo_consent_at) values ($1, now()) on conflict do nothing`, [m.id]);
      members.push({ userId, membershipId: m.id, taskIds });
    }
    streams.push({ id: st.id, measurementId: ms.id, members, team });
    await save(db, { user_ids: userIds }); // сразу: если сервер упадёт посреди подготовки, уборка найдёт всех
  }
  return streams;
}

export async function startLoadTest(db: Db, cfg: Config, files: FileStore, ownerId: string, p: LoadParams = DEFAULT_PARAMS) {
  if (current) throw new Error('busy');
  const token = randomBytes(24).toString('hex');
  current = { token, child: null, timer: null, stopping: false };
  await db.query(
    `insert into load_test (id, status, owner_id, params, user_ids, progress, result, started_at, finished_at) values (1, 'preparing', $1, $2, '{}', null, null, now(), null)
     on conflict (id) do update set status = 'preparing', owner_id = $1, params = $2, user_ids = '{}', progress = null, result = null, started_at = now(), finished_at = null, updated_at = now()`,
    [ownerId, JSON.stringify(p)],
  );
  void run(db, cfg, files, ownerId, p, token).catch(async (e: unknown) => {
    await cleanupLoadTest(db, files).catch(() => {});
    await save(db, { status: 'failed', finished_at: new Date(), progress: { note: `Ошибка: ${String((e as Error)?.message ?? e).slice(0, 200)}` } }).catch(() => {});
    current = null;
  });
}

export async function stopLoadTest() {
  if (!current) return false;
  current.stopping = true;
  current.child?.kill('SIGTERM');
  return true;
}

async function run(db: Db, cfg: Config, files: FileStore, ownerId: string, p: LoadParams, token: string) {
  const prepStart = Date.now();
  const streams = await prepare(db, ownerId, p);
  const prepareSec = Math.round((Date.now() - prepStart) / 1000);
  if (current?.stopping) throw new Error('Остановлено');

  // Пропуска для тестовых людей: действуют до конца проверки (+5 минут)
  const key = new TextEncoder().encode(cfg.jwtSecret);
  const ttl = `${p.minutes + 5}m`;
  const sign = (sub: string) => new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setIssuedAt().setExpirationTime(ttl).sign(key);
  const plan = {
    base: `http://127.0.0.1:${cfg.port}/v1`,
    header: token,
    minutes: p.minutes,
    owner: await sign(ownerId),
    streams: await Promise.all(
      streams.map(async (s) => ({
        id: s.id,
        measurementId: s.measurementId,
        team: await Promise.all(s.team.map(sign)),
        members: await Promise.all(s.members.map(async (m) => ({ token: await sign(m.userId), membershipId: m.membershipId, taskIds: m.taskIds }))),
      })),
    ),
  };
  const planFile = path.join(os.tmpdir(), `kaktus-load-${token.slice(0, 8)}.json`);
  await writeFile(planFile, JSON.stringify(plan), { mode: 0o600 });

  await save(db, { status: 'running', progress: { phase: 'Нагрузка идёт', elapsedSec: 0, prepareSec } });
  const samples: Sample[] = [];
  let prev = cpuTimes();
  const { totalMb } = await memInfo();
  const diskBefore = await diskInfo(cfg.uploadDir);
  let lastProgress: Record<string, unknown> = {};
  const t0 = Date.now();
  if (current) {
    current.timer = setInterval(async () => {
      const now = cpuTimes();
      const cpu = Math.round((1 - (now.idle - prev.idle) / Math.max(1, now.total - prev.total)) * 100);
      prev = now;
      const m = await memInfo();
      samples.push({ t: Math.round((Date.now() - t0) / 1000), cpu, memUsedPct: Math.round((1 - m.availMb / m.totalMb) * 100), memAvailMb: m.availMb, load1: +os.loadavg()[0].toFixed(2), appMb: Math.round(process.memoryUsage().rss / 1048576) });
      const last = samples[samples.length - 1];
      await save(db, { progress: { phase: 'Нагрузка идёт', elapsedSec: last.t, totalSec: p.minutes * 60, cpu: last.cpu, memUsedPct: last.memUsedPct, prepareSec, ...lastProgress } }).catch(() => {});
    }, 3000);
  }

  const runner = path.join(path.dirname(fileURLToPath(import.meta.url)), 'load-test-runner.js');
  const report = await new Promise<Record<string, unknown> | null>((resolve) => {
    const child = spawn(process.execPath, [runner, planFile], { stdio: ['ignore', 'pipe', 'inherit'] });
    if (current) current.child = child;
    let final: Record<string, unknown> | null = null;
    let buf = '';
    child.stdout!.on('data', (d: Buffer) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        try {
          const msg = JSON.parse(line) as { type: string; data: Record<string, unknown> };
          if (msg.type === 'progress') lastProgress = { live: msg.data };
          if (msg.type === 'final') final = msg.data;
        } catch {
          // не JSON — пропускаем
        }
      }
    });
    child.on('exit', () => resolve(final));
  });
  if (current?.timer) clearInterval(current.timer);
  await rm(planFile, { force: true });
  const stopped = !!current?.stopping;
  const diskAfterLoad = await diskInfo(cfg.uploadDir);

  await save(db, { status: 'cleaning', progress: { phase: 'Удаляю тестовые данные' } });
  await cleanupLoadTest(db, files);
  const peak = (k: keyof Sample) => Math.max(0, ...samples.map((s) => s[k] as number));
  const avg = (k: keyof Sample) => Math.round(samples.reduce((a, s) => a + (s[k] as number), 0) / Math.max(1, samples.length));
  const result = {
    stopped,
    params: p,
    prepareSec,
    durationSec: Math.round((Date.now() - t0) / 1000),
    server: {
      cpus: os.cpus().length,
      memTotalMb: totalMb,
      cpuPeak: peak('cpu'),
      cpuAvg: avg('cpu'),
      memUsedPeakPct: peak('memUsedPct'),
      memAvailMinMb: Math.min(...samples.map((s) => s.memAvailMb), totalMb),
      appPeakMb: peak('appMb'),
      loadPeak: peak('load1'),
      diskBefore,
      diskDuring: diskAfterLoad,
      diskAfter: await diskInfo(cfg.uploadDir),
    },
    samples: samples.filter((_, i) => i % 2 === 0).map((s) => [s.t, s.cpu, s.memUsedPct]),
    scenarios: report,
  };
  await save(db, { status: stopped ? 'stopped' : 'done', result, progress: null, finished_at: new Date(), user_ids: [] });
  current = null;
}
