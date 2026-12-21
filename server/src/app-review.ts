/**
 * Вход для проверки Apple. Владелец нажимает кнопку в приложении — сервер готовит отдельный поток «Проверка Apple»
 * с примерами данных, участника и координатора команды и выдаёт обоим новые личные коды входа.
 * Поток изолирован: проверяющий не видит настоящих участников. Повторное нажатие — новые коды, старые перестают работать.
 */
import type { AuthService } from './auth.js';
import type { Queryable } from './db/index.js';
import { addDays, todayIn } from './lib/time.js';
import { createStream, seedMemberGoals } from './streams.js';

export const REVIEW_STREAM_NAME = 'Проверка Apple';
const TZ = 'Asia/Almaty';

type Row = { stream_id: string | null; participant_id: string | null; team_id: string | null };

async function approvedMembership(q: Queryable, streamId: string, userId: string) {
  const [m] = await q.query<{ id: string }>(`select id from memberships where stream_id = $1 and user_id = $2 and status = 'approved'`, [streamId, userId]);
  return m?.id ?? null;
}

/** Участник с примерами данных: профиль, цели, задачи, заявления, шаги. */
async function addParticipant(q: Queryable, auth: AuthService, streamId: string, p: { first: string; last: string; consent: string; sample: number }) {
  const { userId } = await auth.createCodeUser(q, { name: `${p.first} ${p.last}`, firstName: p.first, lastName: p.last, consentVersion: p.consent });
  await q.query(
    `update users set about = $2, contract = $3, contract_accepted_at = now(), profile_completed = true, sex = 'female' where id = $1`,
    [userId, 'Я являюсь источником энергии и любви', 'Каждый день делаю шаг к своим целям'],
  );
  const [m] = await q.query<{ id: string }>(
    `insert into memberships (stream_id, user_id, status, decided_at) values ($1, $2, 'approved', now()) returning id`,
    [streamId, userId],
  );
  await seedMemberGoals(q, m.id, streamId);
  const goals = await q.query<{ id: string; title: string }>('select id, title from goals where membership_id = $1 order by position', [m.id]);
  const results: Record<string, string> = {
    Здоровье: 'Минус 5 кг и 10 000 шагов каждый день',
    Отношения: 'Ужинать с семьёй без телефона 5 раз в неделю',
    Финансы: 'Доход 1 500 000 ₸ в месяц',
  };
  for (const g of goals) {
    if (results[g.title]) await q.query('update goals set result = $2 where id = $1', [g.id, results[g.title]]);
  }
  const today = todayIn(TZ);
  const health = goals.find((g) => g.title === 'Здоровье') ?? goals[0];
  if (health) {
    const [t] = await q.query<{ id: string }>(
      `insert into tasks (id, membership_id, goal_id, text, date, repeat_daily) values (gen_random_uuid(), $1, $2, 'Выпить 2 литра воды', $3, true) returning id`,
      [m.id, health.id, addDays(today, -6)],
    );
    for (let d = 1; d <= 5; d++) {
      await q.query('insert into task_completions (task_id, date, done) values ($1, $2, true)', [t.id, addDays(today, -d)]);
    }
  }
  const lines = ['Я благодарна за этот день и выбираю действовать.', 'Сегодня я делаю шаг к своей цели.', 'Я спокойна, уверена и открыта новому.'];
  for (let d = 1; d <= 3; d++) {
    await q.query('insert into statements (membership_id, date, text) values ($1, $2, $3)', [m.id, addDays(today, -d), lines[(d + p.sample) % 3]]);
  }
  for (let d = 1; d <= 7; d++) {
    await q.query('insert into steps (membership_id, date, count) values ($1, $2, $3)', [m.id, addDays(today, -d), 6500 + ((d * 1700 + p.sample * 900) % 6000)]);
  }
  return userId;
}

/** Готовит (или чинит) поток и аккаунты для проверки Apple и выдаёт новые коды входа. */
export async function prepareAppReview(q: Queryable, auth: AuthService, ownerId: string, consentVersion: string) {
  const [saved] = await q.query<Row>('select stream_id, participant_id, team_id from app_review where id = 1');
  let streamId = saved?.stream_id ?? null;
  if (streamId) {
    const [s] = await q.query<{ archived_at: Date | null }>('select archived_at from streams where id = $1', [streamId]);
    if (!s) streamId = null;
    else if (s.archived_at) await q.query('update streams set archived_at = null where id = $1', [streamId]);
  }
  let participantId = streamId ? (saved?.participant_id ?? null) : null;
  let teamId = streamId ? (saved?.team_id ?? null) : null;

  if (!streamId) {
    const s = await createStream(q, { name: REVIEW_STREAM_NAME, ownerId, startDate: addDays(todayIn(TZ), -14), durationDays: 90, requireApproval: false });
    streamId = s.id;
    await q.query(
      `update streams set modules = $2 where id = $1`,
      [streamId, JSON.stringify({ statements: true, steps: true, analyses: true, goals: true, ai: true, rating: true, blog: true })],
    );
    const start = addDays(todayIn(TZ), 3);
    await q.query(
      `insert into calendar_events (stream_id, kind, title, start_date, end_date, time, description, created_by)
       values ($1, 'vector', 'Vector — часть 2', $2, $3, '10:00', 'Пример события календаря потока', $4)`,
      [streamId, start, addDays(start, 2), ownerId],
    );
    await addParticipant(q, auth, streamId, { first: 'Анна', last: 'Пример', consent: consentVersion, sample: 1 });
  }

  if (!participantId || !(await approvedMembership(q, streamId, participantId))) {
    participantId = await addParticipant(q, auth, streamId, { first: 'Apple', last: 'Review', consent: consentVersion, sample: 0 });
  }
  const [inTeam] = teamId ? await q.query(`select 1 from stream_moderators where stream_id = $1 and user_id = $2`, [streamId, teamId]) : [];
  if (!teamId || !inTeam) {
    ({ userId: teamId } = await auth.createCodeUser(q, { name: 'Apple Review Team', isModerator: true }));
    await q.query(`insert into stream_moderators (stream_id, user_id, role, added_by) values ($1, $2, 'coordinator', $3)`, [streamId, teamId, ownerId]);
  }

  await q.query(
    `insert into app_review (id, stream_id, participant_id, team_id, updated_at) values (1, $1, $2, $3, now())
     on conflict (id) do update set stream_id = $1, participant_id = $2, team_id = $3, updated_at = now()`,
    [streamId, participantId, teamId],
  );
  const participantCode = await auth.setLoginCode(q, participantId, { revokeSessions: true });
  const teamCode = await auth.setLoginCode(q, teamId, { revokeSessions: true });
  const [s] = await q.query<{ name: string; code: string }>('select name, code from streams where id = $1', [streamId]);
  return { streamId, streamName: s.name, streamCode: s.code, participantCode, teamCode };
}
