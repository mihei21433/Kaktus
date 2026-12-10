/** «Блог»: подключение Instagram, экраны участника и тренера. Раздел включается в потоке (modules.blog). */
import type { FastifyInstance } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';

import { requireModerator, requireStreamAccess } from '../access.js';
import { manualPublishedAt, memberBlog, parseInstagramLink, type Period, periodStart, streamBlog, teamFeed } from '../blog.js';
import type { Deps } from '../context.js';
import { IgError, NEVER } from '../instagram/client.js';
import { sealToken, syncAccount } from '../instagram/sync.js';
import { ApiError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { parse, zId } from '../lib/validate.js';
import { requireMember } from '../membership.js';
import { STREAM_SELECT, type StreamRow } from '../streams.js';

const zMediaId = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/) });
const zPeriod = z.object({ period: z.enum(['week', 'month', 'stream']).default('week') });
const blogOn = (s: { modules: unknown }) => (s.modules as { blog?: boolean } | null)?.blog === true;

export async function blogRoutes(app: FastifyInstance, { db, cfg, ig }: Deps) {
  const key = new TextEncoder().encode(cfg.jwtSecret);

  async function requireBlog(userId: string) {
    const r = await requireMember(db, userId);
    if (!blogOn(r.stream)) throw forbidden('Раздел «Блог» не включён в вашем потоке');
    return r;
  }

  /* ---------- Участник: подключение ---------- */

  app.get('/me/instagram', async (req) => {
    const [a] = await db.query<{ username: string; followers_count: number | null; last_sync_at: Date | null; last_error: string | null; connected_at: Date }>(
      'select username, followers_count, last_sync_at, last_error, connected_at from instagram_accounts where user_id = $1',
      [req.userId],
    );
    return {
      configured: ig.configured,
      login: ig.login,
      followers: a?.followers_count ?? null,
      connected: !!a,
      username: a?.username ?? null,
      lastSyncAt: a?.last_sync_at ?? null,
      needsReconnect: a?.last_error === 'reconnect',
      lastError: a?.last_error && a.last_error !== 'reconnect' ? a.last_error : null,
    };
  });

  /** Ссылка на вход в Instagram. return: куда вернуть после входа — в приложение или в веб-версию. */
  app.post('/me/instagram/connect', async (req) => {
    const { return: ret } = parse(z.object({ return: z.enum(['app', 'web']).default('app') }), req.body ?? {});
    await requireBlog(req.userId);
    if (!ig.configured) throw new ApiError(503, 'not_configured', 'Подключение Instagram ещё не настроено — скажите владельцу');
    const state = await new SignJWT({ u: req.userId, r: ret }).setProtectedHeader({ alg: 'HS256' }).setAudience('ig-connect').setExpirationTime('15m').sign(key);
    return { url: ig.authorizeUrl(state) };
  });

  app.post('/me/instagram/disconnect', async (req) => {
    await db.tx(async (q) => {
      await q.query("delete from ig_media where user_id = $1 and source = 'instagram'", [req.userId]);
      await q.query('delete from ig_followers where user_id = $1', [req.userId]);
      await q.query('delete from instagram_accounts where user_id = $1', [req.userId]);
    });
    return { ok: true };
  });

  app.post('/me/instagram/sync', { config: { rateLimit: { max: 6, timeWindow: '10 minutes' } } }, async (req) => {
    const [a] = await db.query('select 1 from instagram_accounts where user_id = $1', [req.userId]);
    if (!a) throw notFound('Instagram не подключён');
    return syncAccount(db, ig, cfg.jwtSecret, req.userId);
  });

  /* ---------- Участник: экраны ---------- */

  app.get('/me/blog', async (req) => {
    const { period } = parse(zPeriod, req.query);
    const { stream } = await requireBlog(req.userId);
    return memberBlog(db, req.userId, stream.id, periodStart(period as Period, stream));
  });

  app.get('/me/blog/feed', async (req) => {
    const { stream } = await requireBlog(req.userId);
    return teamFeed(db, req.userId, stream);
  });

  /**
   * Своя публикация по ссылке (без Meta): «Поделиться → Копировать ссылку» в Instagram и вставить сюда.
   * Вид (рилс/пост) — из ссылки, участник может поправить; дата — сегодня или до 7 дней назад.
   */
  app.post('/me/blog/media', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req) => {
    const b = parse(
      z.object({ url: z.string().min(5).max(500), kind: z.enum(['reel', 'post', 'story']).optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
      req.body,
    );
    const { stream } = await requireBlog(req.userId);
    const link = parseInstagramLink(b.url);
    if (!link) throw badRequest('bad_link', 'Это не ссылка на рилс, пост или сторис Instagram. В Instagram: «Поделиться» → «Копировать ссылку»');
    const kind = link.kind === 'story' || b.kind === 'story' || !b.kind ? link.kind : b.kind;
    const at = manualPublishedAt(b.date, stream.timezone);
    if (!at) throw badRequest('bad_date', 'Дата — сегодня или не раньше чем 7 дней назад');
    const id = `m_${link.code}`;
    const [dup] = await db.query<{ user_id: string }>('select user_id from ig_media where id = $1 or (source = $3 and lower(permalink) = lower($2))', [
      id,
      link.permalink,
      'manual',
    ]);
    if (dup) throw new ApiError(409, 'duplicate', dup.user_id === req.userId ? 'Эта публикация уже добавлена' : 'Эту публикацию уже добавил другой участник');
    await db.query(`insert into ig_media (id, user_id, kind, permalink, published_at, source) values ($1, $2, $3, $4, $5, 'manual')`, [
      id,
      req.userId,
      kind,
      link.permalink,
      at,
    ]);
    return { id, kind, permalink: link.permalink, publishedAt: at };
  });

  /** Убрать свою публикацию, добавленную по ссылке (вместе с отметками коллег). */
  app.delete('/me/blog/media/:id', async (req) => {
    const { id } = parse(zMediaId, req.params);
    const [m] = await db.query('delete from ig_media where id = $1 and user_id = $2 and source = $3 returning id', [id, req.userId, 'manual']);
    if (!m) throw notFound('Публикация не найдена');
    return { ok: true };
  });

  /**
   * Поддержка коллеги: лайк или комментарий — человек ставит его в Instagram и отмечает здесь.
   * Комментарий, найденный через Instagram (source = instagram), снять нельзя.
   */
  app.put('/me/blog/media/:id/:kind', async (req) => {
    const { id, kind } = parse(zMediaId.extend({ kind: z.enum(['like', 'comment']) }), req.params);
    const { done } = parse(z.object({ done: z.boolean() }), req.body);
    const { stream } = await requireBlog(req.userId);
    const [m] = await db.query<{ user_id: string }>(
      `select x.user_id from ig_media x join memberships m on m.user_id = x.user_id and m.status = 'approved'
       where x.id = $1 and m.stream_id = $2`,
      [id, stream.id],
    );
    if (!m) throw notFound('Публикация не найдена');
    if (m.user_id === req.userId) throw badRequest('own_media', 'Свои публикации не отмечаются');
    if (done) await db.query(`insert into ig_support (media_id, user_id, kind, source) values ($1, $2, $3, 'self') on conflict do nothing`, [id, req.userId, kind]);
    else await db.query(`delete from ig_support where media_id = $1 and user_id = $2 and kind = $3 and source = 'self'`, [id, req.userId, kind]);
    return { ok: true };
  });

  /* ---------- Команда ---------- */

  app.get('/mod/streams/:id/blog', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const { period } = parse(zPeriod, req.query);
    await requireStreamAccess(db, req.userId, id);
    const [s] = await db.query<StreamRow>(`${STREAM_SELECT} where s.id = $1`, [id]);
    return { ...(await streamBlog(db, id, periodStart(period as Period, s))), configured: ig.configured };
  });

  app.get('/mod/members/:id/blog', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const { period } = parse(zPeriod, req.query);
    const [m] = await db.query<{ user_id: string; stream_id: string }>('select user_id, stream_id from memberships where id = $1', [id]);
    if (!m) throw notFound('Участник не найден');
    await requireStreamAccess(db, req.userId, m.stream_id);
    const [s] = await db.query<StreamRow>(`${STREAM_SELECT} where s.id = $1`, [m.stream_id]);
    const [a] = await db.query<{ username: string }>('select username from instagram_accounts where user_id = $1', [m.user_id]);
    return { instagram: a?.username ?? null, ...(await memberBlog(db, m.user_id, m.stream_id, periodStart(period as Period, s))) };
  });
}

/** Открытые адреса для Meta: возврат после входа, отключение приложения, удаление данных. */
export async function instagramPublicRoutes(app: FastifyInstance, { db, cfg, ig }: Deps) {
  const key = new TextEncoder().encode(cfg.jwtSecret);
  const apiOrigin = new URL(cfg.instagram.redirectUri).origin;

  const back = (ret: string, params: Record<string, string>) => {
    const q = new URLSearchParams(params).toString();
    return ret === 'web' ? `${cfg.appUrl}/blog?${q}` : `kaktus://blog?${q}`;
  };

  app.get('/instagram/callback', async (req, reply) => {
    const p = req.query as { code?: string; state?: string; error?: string; error_reason?: string };
    let userId: string;
    let ret = 'app';
    try {
      const { payload } = await jwtVerify(String(p.state ?? ''), key, { audience: 'ig-connect', algorithms: ['HS256'] });
      userId = String(payload.u);
      ret = String(payload.r ?? 'app');
    } catch {
      return reply.redirect(back('app', { ig: 'error', reason: 'expired' }));
    }
    if (p.error || !p.code) return reply.redirect(back(ret, { ig: 'error', reason: p.error_reason === 'user_denied' ? 'denied' : 'failed' }));
    try {
      const t = await ig.exchangeCode(String(p.code));
      const me = await ig.me(t.token, t.igUserId);
      const [taken] = await db.query<{ user_id: string }>('select user_id from instagram_accounts where ig_user_id = $1', [me.user_id]);
      if (taken && taken.user_id !== userId) return reply.redirect(back(ret, { ig: 'error', reason: 'taken' }));
      await db.query(
        `insert into instagram_accounts (user_id, ig_user_id, username, account_type, token_enc, token_expires_at, login, fb_user_id, followers_count)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (user_id) do update set ig_user_id = excluded.ig_user_id, username = excluded.username, account_type = excluded.account_type,
           token_enc = excluded.token_enc, token_expires_at = excluded.token_expires_at, login = excluded.login, fb_user_id = excluded.fb_user_id,
           followers_count = excluded.followers_count, connected_at = now(), last_error = null, last_sync_at = null`,
        [
          userId,
          me.user_id,
          me.username,
          me.account_type ?? null,
          sealToken(cfg.jwtSecret, t.token),
          t.expiresIn ? new Date(Date.now() + t.expiresIn * 1000) : NEVER,
          ig.login,
          t.fbUserId ?? null,
          me.followers_count ?? null,
        ],
      );
      void syncAccount(db, ig, cfg.jwtSecret, userId).catch(() => {});
      return reply.redirect(back(ret, { ig: 'ok' }));
    } catch (e) {
      req.log.warn({ err: e instanceof IgError ? e.message : String(e) }, 'instagram connect failed');
      return reply.redirect(back(ret, { ig: 'error', reason: e instanceof IgError && e.code === 'no_instagram' ? 'noig' : 'failed' }));
    }
  });

  /** По ID из запроса Meta: ID Instagram (вход через Instagram) или ID в Facebook (вход через Facebook). */
  async function forgetIgUser(metaUserId: string) {
    const rows = await db.query<{ user_id: string }>('select user_id from instagram_accounts where ig_user_id = $1 or fb_user_id = $1', [metaUserId]);
    for (const a of rows) {
      await db.query("delete from ig_media where user_id = $1 and source = 'instagram'", [a.user_id]);
      await db.query('delete from ig_followers where user_id = $1', [a.user_id]);
      await db.query('delete from instagram_accounts where user_id = $1', [a.user_id]);
    }
  }

  const signed = (body: unknown) => {
    const raw = (body as { signed_request?: string } | null)?.signed_request;
    const data = raw ? ig.parseSigned(raw) : null;
    if (!data?.user_id) throw badRequest('bad_signature', 'Неверная подпись');
    return String(data.user_id);
  };

  /** Человек отключил «Кактус» в настройках Instagram. */
  app.post('/instagram/deauthorize', async (req) => {
    await forgetIgUser(signed(req.body));
    return { ok: true };
  });

  /** Запрос на удаление данных из Instagram: удаляем и отдаём ссылку на статус. */
  app.post('/instagram/data-deletion', async (req) => {
    const igUserId = signed(req.body);
    await forgetIgUser(igUserId);
    const code = `del-${Date.now().toString(36)}`;
    return { url: `${apiOrigin}/v1/instagram/data-deletion/status?code=${code}`, confirmation_code: code };
  });

  app.get('/instagram/data-deletion/status', async (_req, reply) =>
    reply.type('text/plain; charset=utf-8').send('Данные Instagram удалены из «Кактуса». Публикации и комментарии, полученные из Instagram, на сервере не хранятся.'),
  );
}
