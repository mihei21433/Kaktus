/**
 * «Блог»: подсчёты для экранов. Команда — участники того же потока (одобренные).
 * Поддержка: комментарий (найден в Instagram) или лайк (через «Кактус» / подтверждён участником).
 */
import type { Queryable } from './db/index.js';
import { addDays, todayIn } from './lib/time.js';
import { avatarUrl } from './people.js';
import { weekStart } from './rating.js';

export type Period = 'week' | 'month' | 'stream';

/** Полночь даты в часовом поясе потока (в UTC). */
export function zonedMidnight(date: string, tz: string): Date {
  const utc = new Date(`${date}T00:00:00Z`);
  const local = new Date(utc.toLocaleString('en-US', { timeZone: tz }));
  return new Date(utc.getTime() - (local.getTime() - utc.getTime()));
}

export function periodStart(period: Period, stream: { timezone: string; start_date: string }): Date {
  const today = todayIn(stream.timezone);
  const from = period === 'week' ? weekStart(today) : period === 'month' ? `${today.slice(0, 8)}01` : stream.start_date;
  return zonedMidnight(from, stream.timezone);
}

/**
 * Ссылка на публикацию Instagram → вид и короткий код.
 * Подходит то, что даёт «Поделиться → Копировать ссылку»: instagram.com/reel/…, /p/…, /tv/…, с ником в пути и параметрами.
 */
export function parseInstagramLink(raw: string): { code: string; kind: 'reel' | 'post'; permalink: string } | null {
  let u: URL;
  try {
    u = new URL(raw.trim().replace(/^(?!https?:\/\/)/i, 'https://'));
  } catch {
    return null;
  }
  if (!/^(www\.|m\.)?(instagram\.com|instagr\.am)$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/\/(reels?|p|tv)\/([A-Za-z0-9_-]{5,40})(\/|$)/);
  if (!m) return null;
  const kind = m[1] === 'p' ? 'post' : 'reel';
  return { code: m[2], kind, permalink: `https://www.instagram.com/${kind === 'post' ? 'p' : 'reel'}/${m[2]}/` };
}

/** Дата публикации, выбранная участником: сегодня — сейчас; раньше — полдень того дня в поясе потока. */
export function manualPublishedAt(date: string | undefined, tz: string, now = new Date()): Date | null {
  const today = todayIn(tz, now);
  if (!date || date === today) return now;
  if (date > today || date < addDays(today, -7)) return null;
  return new Date(zonedMidnight(date, tz).getTime() + 12 * 3600e3);
}

type Person = { user_id: string; name: string; avatar_path: string | null };
const shortName = (n: string) => {
  const [f, l] = n.trim().split(/\s+/);
  return l ? `${f} ${l[0]}.` : f || 'Участник';
};

async function teamOf(q: Queryable, streamId: string): Promise<Person[]> {
  return q.query<Person>(
    `select u.id as user_id, u.name, u.avatar_path from memberships m join users u on u.id = m.user_id
     where m.stream_id = $1 and m.status = 'approved' order by u.name`,
    [streamId],
  );
}

/** Публикации участника за период и кто из команды поддержал каждую. */
export async function memberBlog(q: Queryable, userId: string, streamId: string, from: Date) {
  const team = (await teamOf(q, streamId)).filter((p) => p.user_id !== userId);
  const nameOf = new Map(team.map((p) => [p.user_id, shortName(p.name)]));
  const media = await q.query<{
    id: string;
    kind: string;
    permalink: string;
    published_at: Date;
    like_count: number | null;
    comments_count: number | null;
    source: string;
  }>(
    `select id, kind, permalink, published_at, like_count, comments_count, source from ig_media
     where user_id = $1 and published_at >= $2 order by published_at desc`,
    [userId, from],
  );
  const support = media.length
    ? await q.query<{ media_id: string; user_id: string; kind: string }>('select media_id, user_id, kind from ig_support where media_id = any($1::text[])', [
        media.map((m) => m.id),
      ])
    : [];
  const list = media.map((m) => {
    const s = support.filter((x) => x.media_id === m.id && nameOf.has(x.user_id));
    const commented = [...new Set(s.filter((x) => x.kind === 'comment').map((x) => x.user_id))];
    const liked = [...new Set(s.filter((x) => x.kind === 'like').map((x) => x.user_id))];
    const supported = new Set([...commented, ...liked]);
    return {
      id: m.id,
      kind: m.kind,
      permalink: m.permalink,
      publishedAt: m.published_at,
      likeCount: m.like_count,
      commentsCount: m.comments_count,
      manual: m.source === 'manual',
      commented: commented.map((id) => nameOf.get(id)!),
      liked: liked.map((id) => nameOf.get(id)!),
      notSupported: team.filter((p) => !supported.has(p.user_id)).map((p) => nameOf.get(p.user_id)!),
      team: team.map((p) => ({ name: nameOf.get(p.user_id)!, comment: commented.includes(p.user_id), like: liked.includes(p.user_id) })),
    };
  });
  const supportRate = list.length && team.length ? list.reduce((n, m) => n + (team.length - m.notSupported.length) / team.length, 0) / list.length : null;
  return {
    counts: { reels: list.filter((m) => m.kind === 'reel').length, posts: list.filter((m) => m.kind === 'post').length },
    teamSize: team.length,
    supportRate,
    media: list,
  };
}

/** Лента: публикации коллег за 14 дней и моя поддержка; итог недели. */
export async function teamFeed(q: Queryable, userId: string, stream: { id: string; timezone: string; start_date: string }) {
  const team = (await teamOf(q, stream.id)).filter((p) => p.user_id !== userId);
  if (!team.length) return { items: [], week: { supported: 0, total: 0 } };
  const byId = new Map(team.map((p) => [p.user_id, p]));
  const media = await q.query<{ id: string; user_id: string; kind: string; permalink: string; published_at: Date }>(
    `select id, user_id, kind, permalink, published_at from ig_media
     where user_id = any($1::uuid[]) and published_at >= $2 order by published_at desc limit 200`,
    [team.map((p) => p.user_id), new Date(Date.now() - 14 * 864e5)],
  );
  const mine = new Set(
    (await q.query<{ media_id: string; kind: string }>('select media_id, kind from ig_support where user_id = $1 and media_id = any($2::text[])', [userId, media.map((m) => m.id)])).map(
      (r) => `${r.media_id}|${r.kind}`,
    ),
  );
  const items = media.map((m) => {
    const p = byId.get(m.user_id)!;
    return {
      id: m.id,
      kind: m.kind,
      permalink: m.permalink,
      publishedAt: m.published_at,
      author: { name: shortName(p.name), avatarUrl: avatarUrl(p.avatar_path) },
      myComment: mine.has(`${m.id}|comment`),
      myLike: mine.has(`${m.id}|like`),
    };
  });
  const weekFrom = periodStart('week', stream);
  const thisWeek = items.filter((i) => new Date(i.publishedAt) >= weekFrom);
  return { items, week: { supported: thisWeek.filter((i) => i.myComment || i.myLike).length, total: thisWeek.length } };
}

/** Таблица тренера: по каждому участнику публикации и поддержка коллег за период. */
export async function streamBlog(q: Queryable, streamId: string, from: Date) {
  const rows = await q.query<{
    membership_id: string;
    user_id: string;
    name: string;
    avatar_path: string | null;
    username: string | null;
    reels: number;
    posts: number;
  }>(
    `select m.id as membership_id, u.id as user_id, u.name, u.avatar_path, ia.username,
            (select count(*)::int from ig_media x where x.user_id = u.id and x.kind = 'reel' and x.published_at >= $2) as reels,
            (select count(*)::int from ig_media x where x.user_id = u.id and x.kind = 'post' and x.published_at >= $2) as posts
     from memberships m join users u on u.id = m.user_id left join instagram_accounts ia on ia.user_id = u.id
     where m.stream_id = $1 and m.status = 'approved' order by u.name`,
    [streamId, from],
  );
  const ids = rows.map((r) => r.user_id);
  const media = ids.length
    ? await q.query<{ id: string; user_id: string }>('select id, user_id from ig_media where user_id = any($1::uuid[]) and published_at >= $2', [ids, from])
    : [];
  const support = media.length
    ? await q.query<{ media_id: string; user_id: string; kind: string }>('select media_id, user_id, kind from ig_support where media_id = any($1::text[])', [media.map((m) => m.id)])
    : [];
  const authorOf = new Map(media.map((m) => [m.id, m.user_id]));
  const members = rows.map((r) => {
    const others = media.filter((m) => m.user_id !== r.user_id).length;
    const given = support.filter((s) => s.user_id === r.user_id && authorOf.get(s.media_id) !== r.user_id);
    return {
      membershipId: r.membership_id,
      name: shortName(r.name),
      avatarUrl: avatarUrl(r.avatar_path),
      instagram: r.username,
      reels: r.reels,
      posts: r.posts,
      teamMedia: others,
      commentsGiven: new Set(given.filter((s) => s.kind === 'comment').map((s) => s.media_id)).size,
      likesGiven: new Set(given.filter((s) => s.kind === 'like').map((s) => s.media_id)).size,
    };
  });
  const totalPossible = members.reduce((n, m) => n + m.teamMedia, 0);
  const supportedPairs = new Set(support.filter((s) => authorOf.get(s.media_id) !== s.user_id).map((s) => `${s.media_id}|${s.user_id}`)).size;
  return {
    connected: rows.filter((r) => r.username).length,
    active: members.filter((m) => m.reels + m.posts > 0).length,
    total: rows.length,
    totals: { reels: members.reduce((n, m) => n + m.reels, 0), posts: members.reduce((n, m) => n + m.posts, 0), supportRate: totalPossible ? supportedPairs / totalPossible : null },
    members,
  };
}

