/**
 * Синхронизация Instagram: раз в 30 минут для каждого подключённого — новые рилсы и посты,
 * комментарии под публикациями последних 14 дней; комментарии людей из своего потока засчитываются как поддержка.
 * Ключи доступа продлеваются сами, пока не истекли.
 */
import type { Db, Queryable } from '../db/index.js';
import { open, seal } from '../lib/secretbox.js';
import { IgError, type IgMedia, type InstagramClient } from './client.js';

const PURPOSE = 'instagram-token';
const HISTORY_DAYS = 120;
const COMMENTS_DAYS = 14;
const EVERY_MIN = 30;

export const sealToken = (secret: string, token: string) => seal(secret, PURPOSE, token);
export const openToken = (secret: string, sealed: string) => open(secret, PURPOSE, sealed);

export const mediaKind = (m: IgMedia): 'reel' | 'post' | null =>
  m.media_product_type === 'STORY' ? null : m.media_product_type === 'REELS' ? 'reel' : 'post';

/** Ники команды: участники того же потока с подключённым Instagram (кроме самого автора). */
async function teamByUsername(q: Queryable, ownerId: string): Promise<Map<string, string>> {
  const rows = await q.query<{ username: string; user_id: string }>(
    `select lower(ia.username) as username, ia.user_id
     from memberships mine
     join memberships m on m.stream_id = mine.stream_id and m.status = 'approved'
     join instagram_accounts ia on ia.user_id = m.user_id
     where mine.user_id = $1 and mine.status = 'approved' and ia.user_id <> $1`,
    [ownerId],
  );
  return new Map(rows.map((r) => [r.username, r.user_id]));
}

export async function syncAccount(db: Db, ig: InstagramClient, secret: string, userId: string): Promise<{ media: number; comments: number }> {
  const [acc] = await db.query<{ token_enc: string; token_expires_at: Date; connected_at: Date }>(
    'select token_enc, token_expires_at, connected_at from instagram_accounts where user_id = $1',
    [userId],
  );
  if (!acc) return { media: 0, comments: 0 };
  try {
    let token = openToken(secret, acc.token_enc);
    // Продлеваем заранее: за 10 дней до конца (Meta разрешает продлевать ключ старше суток)
    if (acc.token_expires_at.getTime() - Date.now() < 10 * 864e5 && Date.now() - acc.connected_at.getTime() > 864e5) {
      const r = await ig.refresh(token);
      token = r.token;
      await db.query('update instagram_accounts set token_enc = $2, token_expires_at = $3 where user_id = $1', [
        userId,
        sealToken(secret, token),
        new Date(Date.now() + r.expiresIn * 1000),
      ]);
    }
    const media = (await ig.media(token, new Date(Date.now() - HISTORY_DAYS * 864e5))).filter((m) => mediaKind(m));
    for (const m of media) {
      await db.query(
        `insert into ig_media (id, user_id, kind, permalink, published_at, like_count, comments_count)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (id) do update set permalink = excluded.permalink, like_count = excluded.like_count,
           comments_count = excluded.comments_count, synced_at = now()`,
        [m.id, userId, mediaKind(m), m.permalink, new Date(m.timestamp), m.like_count ?? null, m.comments_count ?? null],
      );
    }
    // Комментарии команды под свежими публикациями
    const team = await teamByUsername(db, userId);
    let found = 0;
    const recent = media.filter((m) => Date.now() - new Date(m.timestamp).getTime() < COMMENTS_DAYS * 864e5 && (m.comments_count ?? 1) > 0);
    if (team.size) {
      for (const m of recent) {
        for (const c of await ig.comments(token, m.id)) {
          const who = team.get((c.username ?? c.from?.username ?? '').toLowerCase());
          if (!who) continue;
          const [ins] = await db.query(
            `insert into ig_support (media_id, user_id, kind, source) values ($1, $2, 'comment', 'instagram')
             on conflict do nothing returning 1 as ok`,
            [m.id, who],
          );
          if (ins) found++;
        }
      }
    }
    await db.query('update instagram_accounts set last_sync_at = now(), last_error = null where user_id = $1', [userId]);
    return { media: media.length, comments: found };
  } catch (e) {
    const reconnect = e instanceof IgError && e.tokenInvalid;
    await db.query('update instagram_accounts set last_sync_at = now(), last_error = $2 where user_id = $1', [
      userId,
      reconnect ? 'reconnect' : String((e as Error).message).slice(0, 300),
    ]);
    return { media: 0, comments: 0 };
  }
}

/** Проход планировщика: до 25 аккаунтов, которые давно не обновлялись. */
export async function runInstagramSync(db: Db, ig: InstagramClient, secret: string): Promise<number> {
  if (!ig.configured) return 0;
  const due = await db.query<{ user_id: string }>(
    `select user_id from instagram_accounts
     where (last_sync_at is null or last_sync_at < now() - make_interval(mins => $1)) and coalesce(last_error, '') <> 'reconnect'
     order by last_sync_at nulls first limit 25`,
    [EVERY_MIN],
  );
  for (const a of due) await syncAccount(db, ig, secret, a.user_id);
  return due.length;
}
