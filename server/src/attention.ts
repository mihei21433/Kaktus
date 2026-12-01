/**
 * Помощник команды без ИИ: «Кому написать сегодня».
 * Правила считаются по тем же данным, что и статусы участников. Сведений о здоровье в причинах нет —
 * только факт сдачи анализов, чтобы список можно было смотреть без записи в журнал доступа.
 */
import type { Queryable } from './db/index.js';
import { addDays, todayIn } from './lib/time.js';
import { avatarUrl } from './people.js';
import { memberStats, type MemberStats } from './stats.js';
import type { StreamRow } from './streams.js';

export type Reason = { kind: string; level: 'high' | 'normal' | 'praise'; text: string };

/** Пороги правил — в одном месте, чтобы их было легко поменять. */
export const ATTENTION = { silentDays: 3, missedStatements: 2, stepsBelowDays: 3, lowRate: 0.5, analysesSoonDays: 3, praiseStreak: 7, contactedHideDays: 2 };

const dayWord = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней');
const ddmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const diff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);

/** Сколько дней подряд, начиная со вчера, выполняется условие. */
function runFromYesterday(st: MemberStats, today: string, test: (d: MemberStats['days'][number]) => boolean) {
  let n = 0;
  for (const d of st.days) {
    if (d.date >= today) continue;
    if (!test(d)) break;
    n++;
  }
  return n;
}

export function reasonsFor(
  st: MemberStats,
  ctx: {
    today: string;
    stream: Pick<StreamRow, 'steps_threshold'> & { modules: Record<string, boolean> };
    measurement?: { name: string; deadline: string; submitted: boolean } | null;
    requiredGoals: string[];
  },
): Reason[] {
  const out: Reason[] = [];
  const { today, stream } = ctx;
  const silence = st.lastActivity ? diff(today, st.lastActivity) : st.dayInStream - 1;
  const silent = st.label !== 'new' && silence >= ATTENTION.silentDays;
  if (silent) out.push({ kind: 'silent', level: 'high', text: st.lastActivity ? `нет отметок ${silence} ${dayWord(silence)}` : 'ни одной отметки с начала потока' });

  if (!silent && stream.modules.statements !== false) {
    const n = runFromYesterday(st, today, (d) => !d.statement);
    if (n >= ATTENTION.missedStatements) out.push({ kind: 'statements', level: 'normal', text: `нет заявлений ${n} ${dayWord(n)} подряд` });
  }
  if (!silent && stream.modules.steps !== false) {
    const n = runFromYesterday(st, today, (d) => d.steps !== null && d.steps < stream.steps_threshold);
    if (n >= ATTENTION.stepsBelowDays) out.push({ kind: 'steps', level: 'normal', text: `шагов меньше порога ${n} ${dayWord(n)} подряд` });
  }
  if (!silent && st.label !== 'new' && st.taskRate !== null && st.taskRate < ATTENTION.lowRate) {
    out.push({ kind: 'tasks', level: 'normal', text: `выполнено ${Math.round(st.taskRate * 100)} % задач за неделю` });
  }
  const m = ctx.measurement;
  if (stream.modules.analyses !== false && m && !m.submitted) {
    const left = diff(m.deadline, today);
    if (left <= ATTENTION.analysesSoonDays)
      out.push({ kind: 'analyses', level: left <= 1 ? 'high' : 'normal', text: `не сданы анализы «${m.name}», срок ${left <= 0 ? 'сегодня' : ddmm(m.deadline)}` });
  }
  if (st.dayInStream >= 2) for (const g of ctx.requiredGoals) out.push({ kind: 'goal', level: 'normal', text: `не заполнена обязательная цель «${g}»` });

  if (!out.length && st.streak >= ATTENTION.praiseStreak) out.push({ kind: 'praise', level: 'praise', text: `${st.streak} ${dayWord(st.streak)} подряд без пропусков — можно похвалить` });
  return out;
}

export type AttentionItem = {
  membershipId: string;
  name: string;
  avatarUrl: string | null;
  phone: string | null;
  streamId: string;
  streamName: string;
  reasons: Reason[];
  contactedAt: string | null;
  contactedBy: string | null;
};

/** Список по потокам, которые видит модератор. Отмеченные «связались» за последние 2 дня — отдельно. */
export async function attentionList(q: Queryable, streams: StreamRow[]) {
  const items: AttentionItem[] = [];
  for (const s of streams) items.push(...(await attentionForStream(q, s)));
  return splitAttention(items);
}

/** Все участники потока, которым нужно внимание (и кого похвалить), с отметками «связались». */
export async function attentionForStream(q: Queryable, s: StreamRow, precomputed?: Map<string, MemberStats>): Promise<AttentionItem[]> {
  const items: AttentionItem[] = [];
  {
    const today = todayIn(s.timezone);
    const members = await q.query<{ id: string; decided_at: Date | null; requested_at: Date; name: string; phone: string | null; email: string | null; avatar_path: string | null }>(
      `select m.id, m.decided_at, m.requested_at, u.name, coalesce(u.contact_phone, u.phone) as phone, u.email, u.avatar_path
       from memberships m join users u on u.id = m.user_id where m.stream_id = $1 and m.status = 'approved'`,
      [s.id],
    );
    if (!members.length) return items;
    const stats = precomputed ?? (await memberStats(q, members, s));
    const [meas] = await q.query<{ id: string; name: string; deadline: string }>(
      `select id, name, deadline::text as deadline from measurements
       where stream_id = $1 and closed_at is null and opens_on <= $2 and deadline >= $2 order by deadline limit 1`,
      [s.id, today],
    );
    const submitted = new Set(
      meas ? (await q.query<{ membership_id: string }>('select membership_id from measurement_results where measurement_id = $1', [meas.id])).map((r) => r.membership_id) : [],
    );
    const goals = await q.query<{ membership_id: string; title: string }>(
      `select g.membership_id, sg.title from goals g join stream_goals sg on sg.id = g.stream_goal_id
       where sg.stream_id = $1 and sg.required and sg.enabled and btrim(g.result) = ''`,
      [s.id],
    );
    const contacts = await q.query<{ membership_id: string; contacted_at: Date; name: string | null }>(
      `select distinct on (c.membership_id) c.membership_id, c.contacted_at, u.name
       from attention_contacts c left join users u on u.id = c.moderator_id
       where c.membership_id = any($1::uuid[]) and c.contacted_at >= $2
       order by c.membership_id, c.contacted_at desc`,
      [members.map((m) => m.id), new Date(`${addDays(today, -(ATTENTION.contactedHideDays - 1))}T00:00:00Z`)],
    );
    const contactOf = new Map(contacts.map((c) => [c.membership_id, c]));
    for (const m of members) {
      const reasons = reasonsFor(stats.get(m.id)!, {
        today,
        stream: { steps_threshold: s.steps_threshold, modules: (s.modules ?? {}) as Record<string, boolean> },
        measurement: meas ? { ...meas, submitted: submitted.has(m.id) } : null,
        requiredGoals: goals.filter((g) => g.membership_id === m.id).map((g) => g.title),
      });
      if (!reasons.length) continue;
      const c = contactOf.get(m.id);
      items.push({
        membershipId: m.id,
        name: m.name || m.phone || m.email || 'Участник',
        avatarUrl: avatarUrl(m.avatar_path),
        phone: m.phone,
        streamId: s.id,
        streamName: s.name,
        reasons,
        contactedAt: c ? c.contacted_at.toISOString() : null,
        contactedBy: c?.name ?? null,
      });
    }
  }
  return items;
}

export function splitAttention(items: AttentionItem[]) {
  const score = (i: AttentionItem) => i.reasons.reduce((n, r) => n + (r.level === 'high' ? 10 : r.level === 'normal' ? 3 : 0), 0);
  items.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name, 'ru'));
  return {
    items: items.filter((i) => !i.contactedAt && i.reasons[0].level !== 'praise'),
    praise: items.filter((i) => !i.contactedAt && i.reasons[0].level === 'praise'),
    contacted: items.filter((i) => i.contactedAt),
  };
}
