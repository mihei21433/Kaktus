// Нагрузка на копию сервера. node load.mjs <сценарий> <одновременно> <секунд>
import { createRequire } from 'node:module';
import { readFileSync, appendFileSync } from 'node:fs';
const require = createRequire('/home/user/kaktus/server/package.json');
const { SignJWT } = require('jose');
const pg = require('pg');
const API = process.env.API || 'http://127.0.0.1:3300/v1';
const [scenario, C, SECS] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4] || 30)];
const seed = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)));
const key = new TextEncoder().encode('load-secret-0123456789abcdef0123456789abcdef');
const tok = (sub) => new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setIssuedAt().setExpirationTime('2h').sign(key);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(new Date());
const pool = new pg.Pool({ connectionString: 'postgres://kaktus:loadpass@127.0.0.1:5440/kaktus', max: 2 });
const members = seed.streams.flatMap((s) => s.members.map((m) => ({ ...m, streamId: s.id })));
const taskRows = (await pool.query('select id, membership_id from tasks')).rows;
const tasksBy = new Map(); for (const t of taskRows) (tasksBy.get(t.membership_id) ?? tasksBy.set(t.membership_id, []).get(t.membership_id)).push(t.id);
const meas = new Map((await pool.query('select stream_id, id from measurements where closed_at is null')).rows.map((r) => [r.stream_id, r.id]));
await pool.end();
const team = seed.streams.flatMap((s) => s.team.map((u) => ({ userId: u, streamId: s.id, members: s.members })));
const files = {
  voice: Buffer.alloc(600 * 1024, 7), // ~1 минута голоса
  blank: process.env.BLANK ? readFileSync(process.env.BLANK) : null,
  photo: process.env.PHOTO ? readFileSync(process.env.PHOTO) : null,
};
const lat = []; let errs = 0, n = 0; const codes = {};
let ip = 0;
async function call(t, ipaddr, method, path, body, type) {
  const t0 = performance.now();
  try {
    const r = await fetch(API + path, { method, headers: { authorization: 'Bearer ' + t, 'x-forwarded-for': ipaddr, ...(body !== undefined ? { 'content-type': type || 'application/json' } : {}) }, body: body === undefined ? undefined : type ? body : JSON.stringify(body), signal: AbortSignal.timeout(60000) });
    await r.arrayBuffer();
    codes[r.status] = (codes[r.status] || 0) + 1;
    if (r.status >= 500 || r.status === 429) errs++;
  } catch (e) { errs++; codes[e.name] = (codes[e.name] || 0) + 1; }
  lat.push(performance.now() - t0); n++;
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const day = (d) => new Date(Date.parse(today) + d * 864e5).toISOString().slice(0, 10);
const flows = {
  // открыть приложение и отметиться: главная, рейтинг, анализы, задачи, шаги
  day: async (u, t, a) => {
    await call(t, a, 'GET', '/me/state');
    await call(t, a, 'GET', `/me/rating?week=current`);
    await call(t, a, 'GET', '/me/analyses');
    const tasks = tasksBy.get(u.membershipId) || [];
    for (const id of tasks.slice(0, 2)) await call(t, a, 'PUT', `/me/tasks/${id}/completions/${today}`, { done: Math.random() < 0.5 });
    await call(t, a, 'PUT', `/me/steps/${today}`, { count: 3000 + Math.floor(Math.random() * 9000), source: 'health_connect' });
    await call(t, a, 'GET', '/me/state');
  },
  // утренний пик: голосовое заявление (каждый раз новый день, чтобы не было «уже отправлено»)
  voice: async (u, t, a) => {
    u.vd = (u.vd ?? 0) + 1; // на сегодня и завтра можно; дальше сервер ответит 4xx — это нормально, файл уже принят
    await call(t, a, 'PUT', `/me/statements/${day(0)}/voice?duration=60`, files.voice, 'audio/mp4');
    await call(t, a, 'GET', '/me/state');
  },
  // бланк анализов: загрузка + распознавание
  blank: async (u, t, a) => {
    const mid = meas.get(u.streamId);
    await call(t, a, 'POST', `/me/measurements/${mid}/blanks`, files.blank, process.env.BLANK_TYPE || 'image/jpeg');
    await call(t, a, 'POST', `/me/measurements/${mid}/recognize`, {});
  },
  // фото Make Over
  photo: async (u, t, a) => {
    await call(t, a, 'PUT', `/me/makeover/photos/1/${pick(['front', 'profile', 'full'])}`, files.photo, 'image/jpeg');
  },
  // команда: обзор, поток, список, досье, внимание
  team: async (u, t, a) => {
    await call(t, a, 'GET', '/mod/overview');
    await call(t, a, 'GET', `/mod/streams/${u.streamId}/hub`);
    await call(t, a, 'GET', `/mod/streams/${u.streamId}/members`);
    await call(t, a, 'GET', `/mod/members/${pick(u.members).membershipId}`);
    await call(t, a, 'GET', `/mod/attention?streamId=${u.streamId}`);
  },
};
const pool2 = scenario === 'team' ? team : members;
const end = Date.now() + SECS * 1000;
const users = [];
for (let i = 0; i < C; i++) { const u = pool2[i % pool2.length]; users.push({ u, t: await tok(u.userId), a: `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}` }); }
const t0 = Date.now();
const THINK = Number(process.env.THINK ?? 10000); // средняя пауза человека между действиями, мс
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await Promise.all(users.map(async (x, i) => {
  await sleep(Math.random() * Math.min(10000, THINK || 1)); // люди приходят не одновременно
  let first = true;
  while (Date.now() < end) {
    await flows[first && scenario === 'voice' ? 'voice' : scenario === 'voice' ? 'day' : scenario](x.u, x.t, x.a);
    first = false;
    if (THINK) await sleep(THINK * (0.5 + Math.random()));
  }
}));
const secs = (Date.now() - t0) / 1000;
lat.sort((a, b) => a - b);
const q = (p) => Math.round(lat[Math.min(lat.length - 1, Math.floor(lat.length * p))] || 0);
const res = { scenario, C, rps: +(n / secs).toFixed(1), n, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: Math.round(lat[lat.length - 1] || 0), errPct: +((errs / Math.max(n, 1)) * 100).toFixed(1), codes };
console.log(JSON.stringify(res));
appendFileSync(new URL('./results.jsonl', import.meta.url), JSON.stringify(res) + '\n');
