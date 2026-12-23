// Наполнение копии сервера: N потоков × M участников, история за DAYS дней
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const SRV = '/home/user/kaktus/server';
const require = createRequire(SRV + '/package.json');
const pg = require('pg');
const { createStream, seedMemberGoals } = await import(SRV + '/dist/streams.js');
const { AuthService } = await import(SRV + '/dist/auth.js');
const { loadConfig } = await import(SRV + '/dist/config.js');
const [STREAMS, PER, DAYS] = [Number(process.argv[2] || 20), Number(process.argv[3] || 50), Number(process.argv[4] || 60)];
const pool = new pg.Pool({ connectionString: 'postgres://kaktus:loadpass@127.0.0.1:5440/kaktus', max: 8 });
const q = { query: async (s, p) => (await pool.query(s, p)).rows };
const cfg = loadConfig({ JWT_SECRET: 'load-secret-0123456789abcdef0123456789abcdef' });
const auth = new AuthService(q, cfg);
const CONSENT = '2026-12-08', MT = (await q.query("select max(mod_terms_version) v from users"))[0].v;
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const { userId: ownerId } = await auth.createCodeUser(q, { name: 'Тренер Нагрузка', isModerator: true, consentVersion: CONSENT });
await q.query("update users set platform_role='owner', profile_completed=true, mod_terms_version=coalesce($2,'1'), mod_terms_accepted_at=now() where id=$1", [ownerId, MT]);
const out = { ownerId, streams: [] };
const text = 'Сегодня я выбираю действовать спокойно и уверенно. Я благодарю себя за каждый шаг, делаю зарядку, пью воду и иду к своей цели. ';
for (let s = 0; s < STREAMS; s++) {
  const st = await createStream(q, { name: `Нагрузка ${s + 1}`, ownerId, startDate: addDays(today, -DAYS), durationDays: 90, requireApproval: false });
  await q.query('update streams set modules=$2 where id=$1', [st.id, JSON.stringify({ statements: true, steps: true, analyses: true, goals: true, ai: true, rating: true, blog: true })]);
  const team = [];
  for (const role of ['coordinator', 'moderator']) {
    const { userId } = await auth.createCodeUser(q, { name: `${role} ${s + 1}`, isModerator: true, consentVersion: CONSENT });
    await q.query("update users set profile_completed=true, mod_terms_version=coalesce($2,'1'), mod_terms_accepted_at=now() where id=$1", [userId, MT]);
    await q.query('insert into stream_moderators (stream_id,user_id,role,added_by) values ($1,$2,$3,$4)', [st.id, userId, role, ownerId]);
    team.push(userId);
  }
  const members = [];
  for (let i = 0; i < PER; i++) {
    const { userId } = await auth.createCodeUser(q, { name: `Участник ${s + 1}-${i + 1}`, firstName: `Участник${i + 1}`, lastName: `Поток${s + 1}`, consentVersion: CONSENT });
    await q.query(`update users set about='Я источник энергии', contract='Каждый день шаг к цели', contract_accepted_at=now(), profile_completed=true, sex=$2 where id=$1`, [userId, i % 2 ? 'male' : 'female']);
    const [m] = await q.query(`insert into memberships (stream_id,user_id,status,decided_at,requested_at) values ($1,$2,'approved',now()-interval '${DAYS} days',now()-interval '${DAYS} days') returning id`, [st.id, userId]);
    await seedMemberGoals(q, m.id, st.id);
    const goals = await q.query('select id from goals where membership_id=$1 order by position', [m.id]);
    await q.query("update goals set result='Минус 5 кг и 10 000 шагов' where membership_id=$1", [m.id]);
    const start = addDays(today, -DAYS);
    for (let t = 0; t < 3; t++) {
      const [task] = await q.query(`insert into tasks (id,membership_id,goal_id,text,date,repeat_daily) values (gen_random_uuid(),$1,$2,$3,$4,true) returning id`, [m.id, goals[t % goals.length].id, ['Выпить 2 литра воды', 'Зарядка 15 минут', 'Прочитать 10 страниц'][t], start]);
      await q.query(`insert into task_completions (task_id,date,done) select $1, d::date, true from generate_series($2::date, $3::date, '1 day') d where random() < 0.7`, [task.id, start, addDays(today, -1)]);
    }
    await q.query(`insert into statements (membership_id,date,text,sent_at) select $1, d::date, $4, d + interval '7 hours' from generate_series($2::date,$3::date,'1 day') d where random() < 0.8`, [m.id, start, addDays(today, -1), text.repeat(3)]);
    await q.query(`insert into steps (membership_id,date,count,source) select $1, d::date, (4000+random()*9000)::int, 'health_connect' from generate_series($2::date,$3::date,'1 day') d`, [m.id, start, addDays(today, -1)]);
    members.push({ userId, membershipId: m.id });
  }
  out.streams.push({ id: st.id, team, members });
  process.stdout.write(`поток ${s + 1}/${STREAMS}\r`);
}
writeFileSync(process.argv[5] || 'seed.json', JSON.stringify(out));
const [c] = await q.query("select (select count(*) from users) u, (select count(*) from statements) st, (select count(*) from steps) sp, (select count(*) from task_completions) tc, pg_size_pretty(pg_database_size('kaktus')) size");
console.log('\nготово', c);
await pool.end();
