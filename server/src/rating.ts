/**
 * Рейтинг шагов потока: неделя с понедельника по воскресенье (по часам потока), сумма шагов и среднее в день.
 * Имя показывается как «Имя Ф.»; участник может скрыть себя — тогда его не видят другие, а сам он видит своё место.
 */
import type { Queryable } from './db/index.js';
import { addDays, todayIn } from './lib/time.js';
import { avatarUrl } from './people.js';

export type RatingRow = {
  rank: number;
  membershipId: string;
  name: string;
  avatarUrl: string | null;
  total: number;
  avgPerDay: number;
  days: number;
  manual: boolean;
  isMe: boolean;
};

/** Понедельник недели, в которую попадает дата. */
export function weekStart(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 — воскресенье
  return addDays(date, -((dow + 6) % 7));
}

const shortName = (first: string, last: string, full: string) => {
  const f = first.trim() || full.trim().split(/\s+/)[0] || 'Участник';
  const l = last.trim() || full.trim().split(/\s+/)[1] || '';
  return l ? `${f} ${l[0].toUpperCase()}.` : f;
};

export async function streamRating(q: Queryable, stream: { id: string; timezone: string }, week: 'current' | 'previous', me?: string) {
  const today = todayIn(stream.timezone);
  const from = week === 'current' ? weekStart(today) : addDays(weekStart(today), -7);
  const to = addDays(from, 6);
  const rows = await q.query<{
    id: string;
    first_name: string;
    last_name: string;
    name: string;
    avatar_path: string | null;
    hide_from_rating: boolean;
    total: number;
    days: number;
    manual: boolean;
  }>(
    `select m.id, u.first_name, u.last_name, u.name, u.avatar_path, u.hide_from_rating,
            coalesce(sum(s.count), 0)::int as total, count(s.date)::int as days,
            coalesce(bool_or(s.source <> 'health_connect'), false) as manual
     from memberships m join users u on u.id = m.user_id
     left join steps s on s.membership_id = m.id and s.date between $2 and $3
     where m.stream_id = $1 and m.status = 'approved'
     group by m.id, u.id`,
    [stream.id, from, to],
  );
  // Дней недели прошло (для среднего): в текущей — до сегодня включительно
  const elapsed = week === 'current' ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1 : 7;
  const hidden = new Set(rows.filter((r) => r.hide_from_rating).map((r) => r.id));
  // Скрытых другим не показываем, места считаются без них; сам скрытый видит себя на своём месте
  const ranked = rows
    .filter((r) => r.total > 0 && (!hidden.has(r.id) || r.id === me))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ru'));
  const shown: RatingRow[] = [];
  ranked.forEach((r, i) => {
    // одинаковый итог — одинаковое место
    const rank = i > 0 && ranked[i - 1].total === r.total ? shown[i - 1].rank : i + 1;
    shown.push({
      rank,
      membershipId: r.id,
      name: shortName(r.first_name, r.last_name, r.name),
      avatarUrl: avatarUrl(r.avatar_path),
      total: r.total,
      avgPerDay: Math.round(r.total / elapsed),
      days: r.days,
      manual: r.manual,
      isMe: r.id === me,
    });
  });
  const meRow = shown.find((r) => r.isMe) ?? null;
  const above = meRow ? [...shown].reverse().find((r) => r.rank < meRow.rank) : undefined;
  return {
    week: { from, to, current: week === 'current' },
    total: shown.length,
    participants: rows.length,
    me: meRow ? { ...meRow, toNext: above ? above.total - meRow.total + 1 : 0 } : null,
    hidden: me ? hidden.has(me) : false,
    rows: shown,
  };
}
