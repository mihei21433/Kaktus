import { statfs } from 'node:fs/promises';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { FastifyReply, FastifyRequest } from 'fastify';

import { requireModerator, streamRole } from './access.js';
import { AuthService } from './auth.js';
import type { Config } from './config.js';
import type { Deps } from './context.js';
import type { Db } from './db/index.js';
import { FileStore } from './files.js';
import { ApiError } from './lib/errors.js';
import { createMessenger, Messenger } from './providers/index.js';
import { createPush, Push } from './push.js';
import { analysesRoutes } from './routes/analyses.js';
import { authRoutes } from './routes/auth.js';
import { dataRoutes } from './routes/data.js';
import { meRoutes } from './routes/me.js';
import { moderatorRoutes } from './routes/moderator.js';
import { isLoadTestRequest } from './load-test.js';
import { streamConfigRoutes } from './routes/stream-config.js';
import { buildStreamWorkbook } from './export.js';
import { InstagramClient } from './instagram/client.js';
import { blogRoutes, instagramPublicRoutes } from './routes/blog.js';
import { calendarRoutes } from './routes/calendar.js';
import { folderRoutes } from './routes/folder.js';
import { makeoverRoutes } from './routes/makeover.js';
import { createLookAnalyzer, type LookAnalyzer } from './makeover-ai.js';
import { createLookImager, type LookImager } from './makeover-image.js';
import { createOpenAi } from './makeover-openai.js';

/** Скрывает токен в адресах подписанных ссылок. */
export const redactUrl = (url: string) => url.replace(/^(\/v1\/(?:audio|files\/(?:blank|export|makeover))\/)[^/?]+/, '$1***');

export async function buildApp(
  db: Db,
  cfg: Config,
  opts: { logger?: boolean; messenger?: Messenger; push?: Push; igFetch?: typeof fetch; lookAi?: LookAnalyzer | null; lookImager?: LookImager | null } = {},
) {
  const app = Fastify({
    // В журнал не пишем подписанные ссылки (аудио, бланки, выгрузка): по ним 10 минут открываются данные о здоровье
    logger:
      opts.logger === false
        ? false
        : {
            serializers: {
              req: (r: { method: string; url: string; ip?: string }) => ({ method: r.method, url: redactUrl(r.url), ip: r.ip }),
            },
          },
    trustProxy: true,
    bodyLimit: 256 * 1024,
    // подписанные ссылки на аудио длиннее стандартных 100 символов
    maxParamLength: 1000,
  });
  const messenger = opts.messenger ?? createMessenger(cfg, app.log);
  const openAi = createOpenAi(cfg.openai);
  const deps: Deps = {
    db,
    cfg,
    messenger,
    auth: new AuthService(db, cfg, messenger),
    push: opts.push ?? createPush(db, cfg, app.log),
    files: new FileStore(cfg.uploadDir),
    ig: new InstagramClient(cfg.instagram, opts.igFetch),
    // Make Over: OpenAI, если задан его ключ; иначе прежние Anthropic (разбор) и Gemini (примерка)
    lookAi: opts.lookAi !== undefined ? opts.lookAi : (openAi?.analyzer ?? createLookAnalyzer(cfg.anthropic)),
    lookImager: opts.lookImager !== undefined ? opts.lookImager : (openAi?.imager ?? createLookImager(cfg.gemini)),
  };

  // Аудио приходит «как есть» (тело запроса = файл)
  // Аудио не читаем в память: маршрут сам пишет поток на диск (запись может быть часовой)
  app.addContentTypeParser(/^audio\//, (_req, payload, done) => done(null, payload));
  // Бланки анализов: фото и PDF
  app.addContentTypeParser(/^(image\/|application\/pdf)/, { parseAs: 'buffer', bodyLimit: 30 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  await app.register(cors, { origin: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute', allowList: (req) => isLoadTestRequest(req.headers['x-load-test']) });

  app.decorateRequest('userId', '');

  app.setErrorHandler((err: unknown, req, reply) => {
    if (err instanceof ApiError) return reply.status(err.status).send({ error: err.code, message: err.message });
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode === 413) return reply.status(413).send({ error: 'too_large', message: 'Файл слишком большой (больше 30 МБ). Загрузите бланк частями или сфотографируйте страницы' });
    if (e.statusCode === 429) return reply.status(429).send({ error: 'too_many_requests', message: 'Слишком много запросов' });
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: 'bad_request', message: e.message });
    req.log.error(err);
    return reply.status(500).send({ error: 'internal', message: 'Ошибка сервера. Попробуйте ещё раз чуть позже' });
  });

  const authenticate = async (req: FastifyRequest, _reply: FastifyReply) => {
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) throw new ApiError(401, 'unauthorized', 'Нужно войти');
    req.userId = await deps.auth.verifyAccess(h.slice(7));
    const [u] = await db.query('select 1 from users where id = $1', [req.userId]);
    if (!u) throw new ApiError(401, 'unauthorized', 'Аккаунт не найден');
  };

  // version — коммит, с которого собран сервер: по нему автовыкатка понимает, что сервер обновился
  app.get('/health', async () => {
    // свободное место на диске с файлами (голосовые, бланки, фото): слежка предупреждает заранее
    let diskFreePct: number | null = null;
    try {
      const st = await statfs(cfg.uploadDir);
      diskFreePct = Math.round((st.bavail / st.blocks) * 100);
    } catch {
      // папки ещё нет — до первой загрузки
    }
    return { ok: true, version: process.env.GIT_SHA || 'dev', diskFreePct };
  });

  app.get('/v1/files/blank/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const id = await deps.auth.verifyBlankToken(token);
    const [b] = await db.query<{ file_path: string; file_name: string }>('select file_path, file_name from blanks where id = $1', [id]);
    if (!b || !(await deps.files.exists(b.file_path))) throw new ApiError(404, 'not_found', 'Бланк не найден');
    const f = deps.files.open(b.file_path);
    return reply
      .header('Content-Type', f.type)
      .header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(b.file_name)}`)
      .header('Cache-Control', 'private, max-age=600')
      .send(f.stream);
  });

  // Фото Make Over и картинки примерки по подписанной ссылке: её выдаёт сервер участнику и команде его потока
  app.get('/v1/files/makeover/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const { id, kind } = await deps.auth.verifyMakeoverToken(token);
    const [p] = await db.query<{ file_path: string }>(
      kind === 'look' ? `select file_path from makeover_looks where id = $1 and status = 'done'` : 'select file_path from makeover_photos where id = $1',
      [id],
    );
    if (!p || !(await deps.files.exists(p.file_path))) throw new ApiError(404, 'not_found', 'Фото не найдено');
    const f = deps.files.open(p.file_path);
    return reply.header('Content-Type', f.type).header('Cache-Control', 'private, max-age=1800').send(f.stream);
  });

  // Выгрузка потока в Excel по ссылке на 10 минут. Доступ к потоку проверяется заново; выгрузка — в журналах участников
  app.get('/v1/files/export/:token', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { token } = req.params as { token: string };
    const { streamId, userId } = await deps.auth.verifyExportToken(token);
    try {
      await requireModerator(db, userId);
      await streamRole(db, userId, streamId);
    } catch {
      throw new ApiError(403, 'forbidden', 'Нет доступа к потоку');
    }
    const { buffer, fileName, membershipIds } = await buildStreamWorkbook(db, streamId);
    for (const m of membershipIds) await db.query(`insert into access_log (moderator_id, membership_id, kind) values ($1, $2, 'export')`, [userId, m]);
    return reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename="kaktus.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`)
      .header('Cache-Control', 'private, no-store')
      .send(buffer);
  });

  // Фото профиля: ссылку знают только те, кому её отдал сервер (участник, его модераторы, команда)
  app.get('/v1/files/avatar/:file', async (req, reply) => {
    const { file } = req.params as { file: string };
    if (!/^[a-f0-9]{32}\.jpg$/.test(file) || !(await deps.files.exists(`avatars/${file}`))) throw new ApiError(404, 'not_found', 'Фото не найдено');
    const f = deps.files.open(`avatars/${file}`);
    return reply.header('Content-Type', 'image/jpeg').header('Cache-Control', 'private, max-age=86400, immutable').send(f.stream);
  });

  // Аудио по подписанной ссылке (без заголовка авторизации — его не умеет передавать плеер)
  app.get('/v1/audio/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const { membershipId, date } = await deps.auth.verifyAudioToken(token);
    const [s] = await db.query<{ audio_path: string | null }>('select audio_path from statements where membership_id = $1 and date = $2', [membershipId, date]);
    if (!s?.audio_path || !(await deps.files.exists(s.audio_path))) throw new ApiError(404, 'not_found', 'Записи нет');
    const f = deps.files.open(s.audio_path);
    return reply.header('Content-Type', f.type).header('Cache-Control', 'private, max-age=600').send(f.stream);
  });

  await app.register(
    async (v1) => {
      await v1.register((r) => authRoutes(r, deps));
      await v1.register((r) => instagramPublicRoutes(r, deps));
      await v1.register(async (r) => {
        r.addHook('preHandler', authenticate);
        await meRoutes(r, deps);
        await dataRoutes(r, deps);
        await moderatorRoutes(r, deps);
        await analysesRoutes(r, deps);
        await streamConfigRoutes(r, deps);
        await blogRoutes(r, deps);
        await folderRoutes(r, deps);
        await calendarRoutes(r, deps);
        await makeoverRoutes(r, deps);
      });
    },
    { prefix: '/v1' },
  );

  return app;
}
