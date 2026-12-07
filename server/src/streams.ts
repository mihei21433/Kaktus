/** Потоки: создание с настройками по умолчанию, представление для приложения. */
import type { Queryable } from './db/index.js';
import { streamCode } from './lib/crypto.js';
import { avatarUrl } from './people.js';
import { addDays } from './lib/time.js';
import { applySettings, templateOf } from './templates.js';

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export const DEFAULT_GOALS: { title: string; color: string; hint: string }[] = [
  { title: 'Здоровье', color: '#4FC879', hint: 'Формулируйте измеримо: вес, показатели, сон' },
  { title: 'Отношения', color: '#F0A63A', hint: 'Что именно должно измениться в отношениях' },
  { title: 'Финансы', color: '#3B9CFF', hint: 'Конкретная сумма или финансовая привычка' },
  { title: 'Личный бренд', color: '#A97BFF', hint: 'Охват, публикации, выступления' },
  { title: 'Вовлечение', color: '#2EC4B6', hint: 'Кого вовлекаете: приглашения, встречи, участие в команде' },
];

export const DEFAULT_MODULES = { statements: true, steps: true, analyses: true, goals: true, ai: false };
export const DEFAULT_NORMS = [
  { id: 'plank', name: 'Планка', unit: 'сек', norm: 90 },
  { id: 'squats', name: 'Приседания', unit: 'раз', norm: 50 },
];

export function formatDeadline(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  return `${d} ${MONTHS_GEN[m - 1]}`;
}

export async function createStream(
  q: Queryable,
  opts: { name: string; ownerId: string; startDate: string; durationDays: number; requireApproval: boolean },
) {
  const lastDay = addDays(opts.startDate, opts.durationDays - 1);
  for (let attempt = 0; ; attempt++) {
    try {
      const [s] = await q.query<{ id: string; code: string }>(
        `insert into streams (name, code, owner_id, start_date, duration_days, goal_deadline, require_approval, modules, norms)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id, code`,
        [
          opts.name,
          streamCode(),
          opts.ownerId,
          opts.startDate,
          opts.durationDays,
          formatDeadline(lastDay),
          opts.requireApproval,
          JSON.stringify(DEFAULT_MODULES),
          JSON.stringify(DEFAULT_NORMS),
        ],
      );
      await q.query(`insert into stream_moderators (stream_id, user_id, role) values ($1, $2, 'coordinator')`, [s.id, opts.ownerId]);
      for (const [i, g] of DEFAULT_GOALS.entries()) {
        await q.query('insert into stream_goals (stream_id, title, color, hint, position) values ($1, $2, $3, $4, $5)', [
          s.id,
          g.title,
          g.color,
          g.hint,
          i,
        ]);
      }
      // Новый поток получает шаблон владельца, если он его сохранял
      const t = await templateOf(q, opts.ownerId);
      if (t) await applySettings(q, s.id, t.settings);
      return s;
    } catch (e) {
      // совпал код с существующим — пробуем другой
      if (attempt < 5 && String((e as Error).message).includes('streams_code_key')) continue;
      throw e;
    }
  }
}

export type StreamRow = {
  id: string;
  name: string;
  code: string;
  timezone: string;
  start_date: string;
  duration_days: number;
  goal_deadline: string;
  steps_threshold: number;
  require_approval: boolean;
  modules: unknown;
  norms: unknown;
  reminders: unknown;
  target_index: number;
  indicator_norms: unknown;
  horizons: unknown;
  allow_custom_goals: boolean;
  moderator: string;
  moderator_phone: string | null;
  moderator_avatar: string | null;
  archived_at: Date | null;
};

export const STREAM_SELECT = `
  select s.id, s.name, s.code, s.timezone, s.start_date::text as start_date, s.duration_days, s.goal_deadline,
         s.steps_threshold, s.require_approval, s.modules, s.norms, s.reminders, s.target_index, s.indicator_norms, s.horizons, s.allow_custom_goals, coalesce(nullif(u.name, ''), 'Модератор') as moderator,
         u.contact_phone as moderator_phone, u.avatar_path as moderator_avatar, s.archived_at
  from streams s join users u on u.id = s.owner_id`;

/** Поток в формате мобильного приложения (тип Stream). */
export function streamView(s: StreamRow) {
  return {
    id: s.id,
    name: s.name,
    code: s.code,
    timezone: s.timezone,
    moderator: s.moderator,
    // контакт владельца потока: только телефон, который он сам указал «для связи», и фото
    moderatorPhone: s.moderator_phone ?? null,
    moderatorAvatarUrl: avatarUrl(s.moderator_avatar),
    startDate: s.start_date,
    durationDays: s.duration_days,
    goalDeadline: s.goal_deadline,
    stepsThreshold: s.steps_threshold,
    norms: s.norms,
    modules: s.modules,
    reminders: s.reminders,
    targetIndex: s.target_index,
    horizons: s.horizons,
    allowCustomGoals: s.allow_custom_goals,
    archived: !!s.archived_at,
  };
}

/** При одобрении участник получает копию глобальных целей потока. */
export async function seedMemberGoals(q: Queryable, membershipId: string, streamId: string) {
  await q.query(
    `insert into goals (id, membership_id, title, color, hint, position, stream_goal_id)
     select gen_random_uuid(), $1, title, color, hint, position, id from stream_goals where stream_id = $2 and enabled`,
    [membershipId, streamId],
  );
}

/** Новая или снова включённая цель потока — добавляем её участникам, у кого её ещё нет. Ответы не трогаем. */
export async function syncStreamGoal(q: Queryable, streamGoalId: string) {
  await q.query(
    `insert into goals (id, membership_id, title, color, hint, position, stream_goal_id)
     select gen_random_uuid(), m.id, sg.title, sg.color, sg.hint, sg.position, sg.id
     from stream_goals sg join memberships m on m.stream_id = sg.stream_id and m.status in ('approved', 'blocked')
     where sg.id = $1 and sg.enabled
       and not exists (select 1 from goals g where g.membership_id = m.id and g.stream_goal_id = sg.id)`,
    [streamGoalId],
  );
}
