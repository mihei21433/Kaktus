/**
 * Отдельный процесс проверки нагрузки: изображает работу тестовых людей через API этого же сервера.
 * Запускает его load-test.ts; план (адрес, пропуска, потоки) — в файле, путь которого первый аргумент.
 * Пишет в stdout строки JSON: {type:'progress'} каждые 5 с и {type:'final'} в конце.
 *
 * Сценарии одновременно:
 * - участники: открыть приложение, рейтинг, анализы, отметить задачи, шаги — пауза ~10 с, и снова;
 * - утренний пик: каждый участник один раз отправляет голосовое (~1 минута) в первые 3 минуты;
 * - Make Over: 6 человек в каждом потоке загружают по 3 фото (~3 МБ) на 2–4 минуте;
 * - бланки анализов: 3 человека одновременно загружают фото бланка и распознают (с 4-й минуты, раз в ~минуту);
 * - команда: обзор, поток, список, досье, «внимание» — пауза ~15 с;
 * - владелец: «Обзор» (с настоящими потоками) раз в 30 с.
 */
import { readFile, rm } from 'node:fs/promises';

import sharp from 'sharp';

type Plan = {
  base: string;
  header: string;
  minutes: number;
  owner: string;
  streams: { id: string; measurementId: string; team: string[]; members: { token: string; membershipId: string; taskIds: string[] }[] }[];
};

const plan = JSON.parse(await readFile(process.argv[2], 'utf8')) as Plan;
await rm(process.argv[2], { force: true });

const end = Date.now() + plan.minutes * 60_000;
const started = Date.now();
const sec = () => (Date.now() - started) / 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (ms: number) => ms * (0.5 + Math.random());
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date());

type Stat = { n: number; err: number; lat: number[]; codes: Record<string, number> };
const stats: Record<string, Stat> = {};
const recent: { t: number; ms: number }[] = [];

async function call(group: string, token: string, method: string, path: string, body?: unknown, type?: string) {
  const s = (stats[group] ??= { n: 0, err: 0, lat: [], codes: {} });
  const t0 = performance.now();
  let code = 'err';
  try {
    const r = await fetch(plan.base + path, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        'x-load-test': plan.header,
        ...(body !== undefined ? { 'content-type': type ?? 'application/json' } : {}),
      },
      body: body === undefined ? undefined : type ? new Uint8Array(body as Buffer) : JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    await r.arrayBuffer();
    code = String(r.status);
    if (r.status >= 500 || r.status === 429) s.err++;
  } catch (e) {
    code = (e as Error).name === 'TimeoutError' ? 'timeout' : 'error';
    s.err++;
  }
  const ms = performance.now() - t0;
  s.n++;
  s.lat.push(ms);
  s.codes[code] = (s.codes[code] ?? 0) + 1;
  if (group === 'Участники: обычные действия') recent.push({ t: Date.now(), ms });
}

const voice = Buffer.alloc(600 * 1024, 7); // ~1 минута голоса (64 кбит/с)
const W = 3000;
const H = 4000;
const noise = Buffer.alloc(W * H * 3);
for (let i = 0; i < noise.length; i++) noise[i] = 110 + (Math.imul(i, 2654435761) >>> 24) % 36;
const photo = await sharp(noise, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
const rows = [
  ['Гемоглобин', '135', 'г/л', '120-140'],
  ['Эритроциты', '4.5', '10^12/л', '3.8-5.1'],
  ['Лейкоциты', '6.2', '10^9/л', '4.0-9.0'],
  ['Тромбоциты', '250', '10^9/л', '150-400'],
  ['Глюкоза', '5.1', 'ммоль/л', '3.9-6.1'],
  ['Холестерин общий', '4.8', 'ммоль/л', '0-5.2'],
  ['Ферритин', '45', 'нг/мл', '13-150'],
  ['ТТГ', '2.1', 'мЕд/л', '0.4-4.0'],
  ['Витамин D', '32', 'нг/мл', '30-100'],
  ['АЛТ', '22', 'Ед/л', '0-33'],
];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2480" height="3508"><rect width="100%" height="100%" fill="#f4f1ea"/>
<text x="120" y="200" font-family="DejaVu Sans, Arial" font-size="64">Результаты исследований</text>
${rows.map((r, i) => r.map((c, j) => `<text x="${120 + j * 560}" y="${400 + i * 110}" font-family="DejaVu Sans, Arial" font-size="52">${c}</text>`).join('')).join('\n')}</svg>`;
const blank = await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();

const members = plan.streams.flatMap((s) => s.members.map((m) => ({ ...m, streamId: s.id, measurementId: s.measurementId, members: s.members })));
const team = plan.streams.flatMap((s) => s.team.map((token) => ({ token, streamId: s.id, members: s.members })));

async function participant(m: (typeof members)[number]) {
  await sleep(Math.random() * 10_000);
  const voiceAt = Date.now() + Math.random() * 180_000;
  let voiceSent = false;
  while (Date.now() < end) {
    const g = 'Участники: обычные действия';
    await call(g, m.token, 'GET', '/me/state');
    await call(g, m.token, 'GET', '/me/rating?week=current');
    await call(g, m.token, 'GET', '/me/analyses');
    for (const id of m.taskIds.slice(0, 2)) await call(g, m.token, 'PUT', `/me/tasks/${id}/completions/${today}`, { done: Math.random() < 0.6 });
    await call(g, m.token, 'PUT', `/me/steps/${today}`, { count: 3000 + Math.floor(Math.random() * 9000), source: 'health_connect' });
    if (!voiceSent && Date.now() >= voiceAt) {
      voiceSent = true;
      await call('Голосовое заявление (1 мин)', m.token, 'PUT', `/me/statements/${today}/voice?duration=60`, voice, 'audio/mp4');
    }
    await sleep(jitter(10_000));
  }
}

async function makeover(m: (typeof members)[number]) {
  await sleep(120_000 + Math.random() * 120_000);
  if (Date.now() >= end) return;
  for (const shot of ['front', 'profile', 'full']) await call('Фото Make Over (3 МБ)', m.token, 'PUT', `/me/makeover/photos/1/${shot}`, photo, 'image/jpeg');
}

async function blanks(m: (typeof members)[number]) {
  await sleep(Math.min(240_000, plan.minutes * 60_000 * 0.4) + Math.random() * 10_000);
  while (Date.now() < end - 30_000) {
    await call('Бланк: загрузка', m.token, 'POST', `/me/measurements/${m.measurementId}/blanks`, blank, 'image/jpeg');
    await call('Бланк: распознавание', m.token, 'POST', `/me/measurements/${m.measurementId}/recognize`, {});
    await sleep(jitter(60_000));
  }
}

async function teamUser(u: (typeof team)[number]) {
  await sleep(Math.random() * 15_000);
  while (Date.now() < end) {
    const g = 'Команда: обзор, поток, список, досье';
    await call(g, u.token, 'GET', '/mod/overview');
    await call(g, u.token, 'GET', `/mod/streams/${u.streamId}/hub`);
    await call(g, u.token, 'GET', `/mod/streams/${u.streamId}/members`);
    await call(g, u.token, 'GET', `/mod/members/${u.members[Math.floor(Math.random() * u.members.length)].membershipId}`);
    await call(g, u.token, 'GET', `/mod/attention?streamId=${u.streamId}`);
    await sleep(jitter(15_000));
  }
}

async function owner() {
  while (Date.now() < end) {
    await call('Владелец: «Обзор»', plan.owner, 'GET', '/mod/overview');
    await sleep(30_000);
  }
}

const q = (a: number[], p: number) => (a.length ? Math.round([...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]) : 0);
const summary = () =>
  Object.fromEntries(
    Object.entries(stats).map(([k, s]) => [k, { n: s.n, err: s.err, p50: q(s.lat, 0.5), p95: q(s.lat, 0.95), max: q(s.lat, 1), codes: s.codes }]),
  );

const progress = setInterval(() => {
  const cut = Date.now() - 15_000;
  const last = recent.filter((r) => r.t >= cut).map((r) => r.ms);
  process.stdout.write(`${JSON.stringify({ type: 'progress', data: { sec: Math.round(sec()), p95: q(last, 0.95), requests: Object.values(stats).reduce((a, s) => a + s.n, 0) } })}\n`);
}, 5000);

const timeline: [number, number, number][] = [];
const tl = setInterval(() => {
  const cut = Date.now() - 10_000;
  const last = recent.filter((r) => r.t >= cut).map((r) => r.ms);
  timeline.push([Math.round(sec()), q(last, 0.5), q(last, 0.95)]);
}, 10_000);

let finished = false;
const finish = () => {
  if (finished) return;
  finished = true;
  clearInterval(progress);
  clearInterval(tl);
  process.stdout.write(`${JSON.stringify({ type: 'final', data: { groups: summary(), timeline, people: members.length, team: team.length } })}\n`);
  process.exit(0);
};
process.on('SIGTERM', finish);

const ocrPeople = plan.streams.slice(0, 3).map((s) => ({ ...s.members[0], streamId: s.id, measurementId: s.measurementId, members: s.members }));
const photoPeople = plan.streams.flatMap((s) => s.members.slice(1, 7).map((m) => ({ ...m, streamId: s.id, measurementId: s.measurementId, members: s.members })));
await Promise.all([...members.map(participant), ...photoPeople.map(makeover), ...ocrPeople.map(blanks), ...team.map(teamUser), owner()]);
finish();
