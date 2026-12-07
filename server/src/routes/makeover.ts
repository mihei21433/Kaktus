/**
 * Make Over: фото по контрольным дням, цветотип, план WOW 14, индекс образа.
 * Фото видят сам участник, команда его потока, тренеры и владелец; другие участники — нет.
 */
import { readFile } from 'node:fs/promises';

import Anthropic from '@anthropic-ai/sdk';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireModerator, requireStreamAccess } from '../access.js';
import type { Deps } from '../context.js';
import { ApiError, badRequest, conflict, notFound } from '../lib/errors.js';
import { todayIn } from '../lib/time.js';
import { parse, zDate, zId } from '../lib/validate.js';
import { LookAiError } from '../makeover-ai.js';
import { OpenAiError } from '../makeover-openai.js';
import { type LookKind, LookImageDeclined, lookLabel, lookOptions, lookPrompt } from '../makeover-image.js';
import {
  AI_PER_DAY,
  AI_STALE_MINUTES,
  aiRunsTotal,
  LOOKS_PER_DAY,
  LOOKS_TOTAL,
  aiRunsToday,
  MAKEOVER_CONSENT_VERSION,
  AREAS,
  buildMakeover,
  beautyIndex,
  CHECKPOINTS,
  MARK_CHECKPOINTS,
  MAX_ITEMS,
  makeoverDay,
  PHOTO_TYPES,
  PLAN_DAYS,
  planProgress,
  SEASONS,
  SHOTS,
  streamPlan,
} from '../makeover.js';
import { requireMember } from '../membership.js';
import { avatarUrl } from '../people.js';

const zCheckpoint = z.coerce.number().int().refine((n) => (CHECKPOINTS as readonly number[]).includes(n), 'Нет такого контрольного дня');
const zPlan = z
  .array(
    z.object({
      title: z.string().trim().min(1, 'У дня нужно название').max(80),
      items: z.array(z.string().trim().min(1).max(240)).min(1, 'В каждом дне нужен хотя бы один пункт').max(MAX_ITEMS),
    }),
  )
  .length(PLAN_DAYS, `В плане ${PLAN_DAYS} дней`);

export async function makeoverRoutes(app: FastifyInstance, { db, files, auth, lookAi, lookImager }: Deps) {
  // фоновые разборы: при остановке сервера дожидаемся их, чтобы не оборвать запись результата
  const aiTasks = new Set<Promise<void>>();
  app.addHook('onClose', async () => {
    await Promise.allSettled([...aiTasks]);
  });

  /* ---------- Участник ---------- */

  app.get('/me/makeover', async (req) => {
    const { membership, stream } = await requireMember(db, req.userId);
    return buildMakeover(db, auth, membership.id, stream.id, todayIn(stream.timezone), { ai: !!lookAi, looks: !!lookImager });
  });

  /** Согласие на фото: без него загрузить фото нельзя. */
  app.post('/me/makeover/consent', async (req) => {
    const { membership } = await requireMember(db, req.userId);
    await db.query(
      `insert into makeover_profiles (membership_id, photo_consent_at) values ($1, now())
       on conflict (membership_id) do update set photo_consent_at = coalesce(makeover_profiles.photo_consent_at, now()), updated_at = now()`,
      [membership.id],
    );
    await db.query(`insert into consent_log (user_id, kind, version) values ($1, 'makeover_photos', $2)`, [req.userId, MAKEOVER_CONSENT_VERSION]);
    return { ok: true };
  });

  /** Отозвать согласие: все фото Make Over и картинки примерки (они сделаны из фото) удаляются с сервера. */
  app.delete('/me/makeover/consent', async (req) => {
    const { membership } = await requireMember(db, req.userId);
    const removed = await db.query<{ file_path: string }>('delete from makeover_photos where membership_id = $1 returning file_path', [membership.id]);
    for (const p of removed) await files.remove(p.file_path);
    await removeLooks(membership.id);
    await db.query('update makeover_profiles set photo_consent_at = null, updated_at = now() where membership_id = $1', [membership.id]);
    return { ok: true, removed: removed.length };
  });

  /** Удалить все картинки примерки участника (при отзыве согласия на фото или на примерку). */
  async function removeLooks(membershipId: string) {
    const looks = await db.query<{ file_path: string | null }>('delete from makeover_looks where membership_id = $1 returning file_path', [membershipId]);
    for (const l of looks) if (l.file_path) await files.remove(l.file_path);
    return looks.length;
  }

  /* ---------- Примерка образа (этап 3) ---------- */

  /** Согласие на передачу фото Make Over в сервис генерации изображений (OpenAI, США). */
  app.post('/me/makeover/looks-consent', async (req) => {
    const { membership } = await requireMember(db, req.userId);
    await db.query(
      `insert into makeover_profiles (membership_id, looks_consent_at) values ($1, now())
       on conflict (membership_id) do update set looks_consent_at = coalesce(makeover_profiles.looks_consent_at, now()), updated_at = now()`,
      [membership.id],
    );
    await db.query(`insert into consent_log (user_id, kind, version) values ($1, 'makeover_looks', $2)`, [req.userId, MAKEOVER_CONSENT_VERSION]);
    return { ok: true };
  });

  /** Отозвать согласие: новые примерки невозможны, все картинки удаляются. */
  app.delete('/me/makeover/looks-consent', async (req) => {
    const { membership } = await requireMember(db, req.userId);
    await db.query('update makeover_profiles set looks_consent_at = null, updated_at = now() where membership_id = $1', [membership.id]);
    return { ok: true, removed: await removeLooks(membership.id) };
  });

  const zLook = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('hair'), cut: z.string().min(1).max(200), color: z.string().min(1).max(200) }),
    z.object({ kind: z.literal('face'), face: z.string().min(1).max(400) }),
    z.object({ kind: z.literal('style'), style: z.string().min(1).max(40) }),
  ]);

  /**
   * Примерить образ: самое свежее фото (анфас — для причёски и лица, полный рост — для стиля) уходит
   * в сервис генерации вместе с выбранным вариантом. Свободного текста нет: только варианты из списка
   * (готовые и подсказки ИИ-разбора). Картинка готовится в фоне — 202, затем опрос GET /me/makeover.
   */
  app.post('/me/makeover/looks', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = parse(zLook, req.body);
    const { membership } = await requireMember(db, req.userId);
    if (!lookImager) throw new ApiError(503, 'looks_unavailable', 'Примерка образа ещё не настроена на сервере');
    const [prof] = await db.query<{ looks_consent_at: Date | null; season: string | null }>(
      'select looks_consent_at, season from makeover_profiles where membership_id = $1',
      [membership.id],
    );
    if (!prof?.looks_consent_at) throw conflict('no_looks_consent', 'Сначала подтвердите согласие на передачу фото в сервис генерации');
    // варианты сверяются со списком: готовые по полу и подсказки последнего ИИ-разбора
    const [u] = await db.query<{ sex: 'female' | 'male' | null }>('select sex from users where id = $1', [req.userId]);
    const [ai] = await db.query<{ result: Parameters<typeof lookOptions>[1] }>(
      `select result from makeover_ai where membership_id = $1 and status = 'done' order by created_at desc limit 1`,
      [membership.id],
    );
    const opts = lookOptions(u?.sex ?? null, ai?.result ?? null);
    const ok =
      b.kind === 'hair' ? opts.cuts.includes(b.cut) && opts.colors.includes(b.color) : b.kind === 'face' ? opts.face.includes(b.face) : opts.styles.includes(b.style);
    if (!ok) throw badRequest('bad_option', 'Такого варианта нет в списке');
    const [pending] = await db.query<{ n: number }>(
      `select count(*)::int as n from makeover_looks where membership_id = $1 and status = 'pending' and created_at > now() - interval '${AI_STALE_MINUTES} minutes'`,
      [membership.id],
    );
    if (pending.n >= 3) throw conflict('looks_running', 'Уже готовятся три картинки — подождите, пока они появятся');
    if ((await aiRunsTotal(db, membership.id, 'look')) >= LOOKS_TOTAL) throw new ApiError(429, 'looks_limit', `Все ${LOOKS_TOTAL} примерок программы уже использованы`);
    if ((await aiRunsToday(db, membership.id, 'look')) >= LOOKS_PER_DAY) throw new ApiError(429, 'looks_limit', `Не больше ${LOOKS_PER_DAY} примерок в сутки. Продолжим завтра`);
    const shot = b.kind === 'style' ? 'full' : 'front';
    const [src] = await db.query<{ file_path: string }>(
      'select file_path from makeover_photos where membership_id = $1 and shot = $2 order by checkpoint desc limit 1',
      [membership.id, shot],
    );
    if (!src || !(await files.exists(src.file_path))) {
      throw conflict(
        shot === 'full' ? 'no_full_photo' : 'no_front_photo',
        shot === 'full' ? 'Для стиля нужно фото в полный рост — загрузите его в разделе «Фото»' : 'Сначала загрузите фото анфас в разделе «Фото»',
      );
    }
    const photo = await readFile(files.absPath(src.file_path));
    const kind: LookKind = b.kind;
    const prompt = lookPrompt(kind, b, u?.sex ?? null, prof.season);
    const [run] = await db.query<{ id: string }>(`insert into makeover_ai_runs (membership_id, kind) values ($1, 'look') returning id`, [membership.id]);
    const [job] = await db.query<{ id: string }>(
      'insert into makeover_looks (membership_id, kind, options, label, model) values ($1, $2, $3, $4, $5) returning id',
      [membership.id, kind, JSON.stringify(b), lookLabel(kind, b), lookImager.model],
    );
    const imager = lookImager;
    const log = req.log;
    const task = (async () => {
      try {
        const img = await imager.generate({ photo, prompt });
        const rel = await files.saveMakeover(membership.id, 'jpg', img);
        const [saved] = await db.query(`update makeover_looks set status = 'done', file_path = $2 where id = $1 returning id`, [job.id, rel]);
        // согласие отозвали, пока картинка готовилась, — файл не нужен
        if (!saved) await files.remove(rel);
      } catch (e) {
        const declined = e instanceof LookImageDeclined;
        if (!declined) {
          log.error(e, 'Примерка образа: ошибка сервиса');
          await db.query('delete from makeover_ai_runs where id = $1', [run.id]);
        }
        const message = e instanceof Error && (declined || /перегружен|не ответил/.test(e.message)) ? e.message : 'Примерка временно недоступна. Попробуйте позже';
        await db.query(`update makeover_looks set status = 'failed', error = $2 where id = $1`, [job.id, message]);
      }
    })().catch((e) => log.error(e, 'Примерка образа: не удалось сохранить результат'));
    aiTasks.add(task);
    void task.finally(() => aiTasks.delete(task));
    return reply.code(202).send({ id: job.id, status: 'pending' });
  });

  /** «Мой выбор»: отметить понравившуюся картинку — её первой видят тренер и можно показать мастеру. */
  app.put('/me/makeover/looks/:id/chosen', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const { chosen } = parse(z.object({ chosen: z.boolean() }), req.body);
    const { membership } = await requireMember(db, req.userId);
    const [l] = await db.query(`update makeover_looks set chosen = $3 where id = $1 and membership_id = $2 and status = 'done' returning id`, [id, membership.id, chosen]);
    if (!l) throw notFound('Картинка не найдена');
    return { ok: true };
  });

  app.delete('/me/makeover/looks/:id', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const { membership } = await requireMember(db, req.userId);
    const [l] = await db.query<{ file_path: string | null }>('delete from makeover_looks where id = $1 and membership_id = $2 returning file_path', [id, membership.id]);
    if (!l) throw notFound('Картинка не найдена');
    if (l.file_path) await files.remove(l.file_path);
    return { ok: true };
  });

  /* ---------- ИИ-разбор (этап 2) ---------- */

  /** Согласие на передачу фото Make Over в сервис ИИ (OpenAI, США) для разбора. */
  app.post('/me/makeover/ai-consent', async (req) => {
    const { membership } = await requireMember(db, req.userId);
    await db.query(
      `insert into makeover_profiles (membership_id, ai_consent_at) values ($1, now())
       on conflict (membership_id) do update set ai_consent_at = coalesce(makeover_profiles.ai_consent_at, now()), updated_at = now()`,
      [membership.id],
    );
    await db.query(`insert into consent_log (user_id, kind, version) values ($1, 'makeover_ai', $2)`, [req.userId, MAKEOVER_CONSENT_VERSION]);
    return { ok: true };
  });

  /** Отозвать согласие: новые разборы невозможны, прежние результаты удаляются. */
  app.delete('/me/makeover/ai-consent', async (req) => {
    const { membership } = await requireMember(db, req.userId);
    await db.query('update makeover_profiles set ai_consent_at = null, updated_at = now() where membership_id = $1', [membership.id]);
    await db.query('delete from makeover_ai where membership_id = $1', [membership.id]);
    return { ok: true };
  });

  /**
   * Разобрать образ: последние фото каждого кадра (анфас обязателен) уходят в сервис ИИ (OpenAI).
   * Ответ идёт до пары минут, поэтому разбор выполняется в фоне: сразу отвечаем 202,
   * приложение опрашивает GET /me/makeover, пока статус «pending».
   * Не больше AI_PER_DAY обращений за сутки — сервис платный.
   */
  app.post('/me/makeover/ai', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { membership } = await requireMember(db, req.userId);
    if (!lookAi) throw new ApiError(503, 'ai_unavailable', 'ИИ-разбор ещё не настроен на сервере');
    const [prof] = await db.query<{ ai_consent_at: Date | null }>('select ai_consent_at from makeover_profiles where membership_id = $1', [membership.id]);
    if (!prof?.ai_consent_at) throw conflict('no_ai_consent', 'Сначала подтвердите согласие на передачу фото в сервис ИИ');
    const [running] = await db.query(
      `select 1 from makeover_ai where membership_id = $1 and status = 'pending' and created_at > now() - interval '${AI_STALE_MINUTES} minutes'`,
      [membership.id],
    );
    if (running) throw conflict('ai_running', 'Разбор уже идёт — подождите пару минут');
    if ((await aiRunsToday(db, membership.id)) >= AI_PER_DAY) throw new ApiError(429, 'ai_limit', `Не больше ${AI_PER_DAY} разборов в сутки. Попробуйте завтра`);
    // по каждому кадру — самое свежее фото (с последнего контрольного дня)
    const rows = await db.query<{ shot: 'front' | 'profile' | 'full'; file_path: string }>(
      `select distinct on (shot) shot, file_path from makeover_photos where membership_id = $1 order by shot, checkpoint desc`,
      [membership.id],
    );
    if (!rows.some((r) => r.shot === 'front')) throw conflict('no_front_photo', 'Сначала загрузите фото анфас в разделе «Фото»');
    const photos = [];
    for (const shot of SHOTS) {
      const r = rows.find((x) => x.shot === shot);
      if (r && (await files.exists(r.file_path))) photos.push({ shot, data: await readFile(files.absPath(r.file_path)) });
    }
    const [u] = await db.query<{ sex: 'female' | 'male' | null }>('select sex from users where id = $1', [req.userId]);
    // обращение занимает место в лимите сразу, чтобы параллельные запросы не обошли его
    const [run] = await db.query<{ id: string }>('insert into makeover_ai_runs (membership_id) values ($1) returning id', [membership.id]);
    const [job] = await db.query<{ id: string }>('insert into makeover_ai (membership_id, model) values ($1, $2) returning id', [membership.id, lookAi.model]);
    const analyzer = lookAi;
    const log = req.log;
    const task = (async () => {
      try {
        const result = await analyzer.analyze({ photos, sex: u?.sex ?? null });
        await db.query(`update makeover_ai set status = 'done', result = $2 where id = $1`, [job.id, JSON.stringify(result)]);
      } catch (e) {
        let message = 'Сервис ИИ не ответил. Попробуйте ещё раз';
        if (e instanceof LookAiError) message = e.message;
        else if (e instanceof Anthropic.RateLimitError || (e instanceof OpenAiError && (e.status === 429 || e.status >= 500))) {
          message = 'Сервис ИИ перегружен. Попробуйте через пару минут';
          log.warn(e, 'ИИ-разбор: сервис перегружен');
        } else if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || (e instanceof OpenAiError && [401, 403].includes(e.status))) {
          message = 'ИИ-разбор временно недоступен';
          log.error(e, 'ИИ-разбор: ключ сервиса ИИ не принят');
        } else log.error(e, 'ИИ-разбор: ошибка');
        // ответ без разбора (отказ) засчитывается в лимит; сбой сервиса — нет
        if (!(e instanceof LookAiError)) await db.query('delete from makeover_ai_runs where id = $1', [run.id]);
        await db.query(`update makeover_ai set status = 'failed', error = $2 where id = $1`, [job.id, message]);
      }
    })().catch((e) => log.error(e, 'ИИ-разбор: не удалось сохранить результат'));
    aiTasks.add(task);
    void task.finally(() => aiTasks.delete(task));
    return reply.code(202).send({ id: job.id, status: 'pending' });
  });

  /** Фото кадра контрольного дня; если кадр уже был — заменяется. */
  app.put('/me/makeover/photos/:checkpoint/:shot', { bodyLimit: 30 * 1024 * 1024, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const p = parse(z.object({ checkpoint: zCheckpoint, shot: z.enum(SHOTS) }), req.params);
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const ext = PHOTO_TYPES[type];
    if (!ext) throw new ApiError(415, 'bad_file', 'Загрузите фото в формате JPG, PNG или WEBP');
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length < 100) throw badRequest('empty_file', 'Файл пустой');
    const { membership } = await requireMember(db, req.userId);
    const [prof] = await db.query<{ photo_consent_at: Date | null }>('select photo_consent_at from makeover_profiles where membership_id = $1', [membership.id]);
    if (!prof?.photo_consent_at) throw conflict('no_consent', 'Сначала подтвердите согласие на хранение фото');
    const rel = await files.saveMakeover(membership.id, ext, body);
    const [old] = await db.query<{ file_path: string }>(
      'select file_path from makeover_photos where membership_id = $1 and checkpoint = $2 and shot = $3',
      [membership.id, p.checkpoint, p.shot],
    );
    const [row] = await db.query<{ id: string }>(
      `insert into makeover_photos (membership_id, checkpoint, shot, file_path, mime, size) values ($1, $2, $3, $4, $5, $6)
       on conflict (membership_id, checkpoint, shot) do update set file_path = excluded.file_path, mime = excluded.mime, size = excluded.size, created_at = now()
       returning id`,
      [membership.id, p.checkpoint, p.shot, rel, type, body.length],
    );
    if (old) await files.remove(old.file_path);
    return { id: row.id };
  });

  app.delete('/me/makeover/photos/:id', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const { membership } = await requireMember(db, req.userId);
    const [p] = await db.query<{ file_path: string }>('delete from makeover_photos where id = $1 and membership_id = $2 returning file_path', [id, membership.id]);
    if (!p) throw notFound('Фото не найдено');
    await files.remove(p.file_path);
    return { ok: true };
  });

  /** Цветотип по тесту участника — предварительный, пока его не подтвердит тренер. */
  app.put('/me/makeover/season', async (req) => {
    const b = parse(z.object({ season: z.enum(SEASONS) }), req.body);
    const { membership } = await requireMember(db, req.userId);
    await db.query(
      `insert into makeover_profiles (membership_id, season) values ($1, $2)
       on conflict (membership_id) do update set season = excluded.season, season_confirmed = false, updated_at = now()`,
      [membership.id, b.season],
    );
    return { ok: true };
  });

  /** Отметить пункт плана WOW 14. */
  app.put('/me/makeover/done', async (req) => {
    const b = parse(z.object({ day: z.number().int().min(1).max(PLAN_DAYS), item: z.number().int().min(0).max(MAX_ITEMS - 1), done: z.boolean() }), req.body);
    const { membership, stream } = await requireMember(db, req.userId);
    const [s] = await db.query<{ makeover_plan: unknown }>('select makeover_plan from streams where id = $1', [stream.id]);
    if (b.item >= streamPlan(s.makeover_plan).plan[b.day - 1].items.length) throw notFound('Такого пункта в плане нет');
    if (b.done) {
      await db.query('insert into makeover_done (membership_id, day, item) values ($1, $2, $3) on conflict do nothing', [membership.id, b.day, b.item]);
    } else {
      await db.query('delete from makeover_done where membership_id = $1 and day = $2 and item = $3', [membership.id, b.day, b.item]);
    }
    return { ok: true };
  });

  /* ---------- Команда потока ---------- */

  async function memberForTeam(userId: string, membershipId: string) {
    const [m] = await db.query<{ id: string; stream_id: string; timezone: string }>(
      'select m.id, m.stream_id, s.timezone from memberships m join streams s on s.id = m.stream_id where m.id = $1',
      [membershipId],
    );
    if (!m) throw notFound('Участник не найден');
    await requireModerator(db, userId);
    await requireStreamAccess(db, userId, m.stream_id);
    return m;
  }

  /** Make Over участника для тренера: фото, цветотип, план, индекс. */
  app.get('/mod/members/:id/makeover', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const m = await memberForTeam(req.userId, id);
    return buildMakeover(db, auth, m.id, m.stream_id, todayIn(m.timezone), { ai: !!lookAi, looks: !!lookImager });
  });

  /** Тренер подтверждает или меняет цветотип. */
  app.put('/mod/members/:id/makeover/season', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(z.object({ season: z.enum(SEASONS).nullable(), confirmed: z.boolean() }), req.body);
    const m = await memberForTeam(req.userId, id);
    await db.query(
      `insert into makeover_profiles (membership_id, season, season_confirmed) values ($1, $2, $3)
       on conflict (membership_id) do update set season = excluded.season, season_confirmed = excluded.season_confirmed, updated_at = now()`,
      [m.id, b.season, b.season !== null && b.confirmed],
    );
    return { ok: true };
  });

  /** Отметка индекса образа: направление на контрольный день. level null — снять отметку. */
  app.put('/mod/members/:id/makeover/marks', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(
      z.object({
        area: z.enum(AREAS),
        checkpoint: z.number().int().refine((n) => (MARK_CHECKPOINTS as readonly number[]).includes(n), 'Отметки ставятся на днях 14, 30, 60 и 90'),
        level: z.number().int().min(0).max(2).nullable(),
      }),
      req.body,
    );
    const m = await memberForTeam(req.userId, id);
    if (b.level === null) {
      await db.query('delete from makeover_marks where membership_id = $1 and area = $2 and checkpoint = $3', [m.id, b.area, b.checkpoint]);
    } else {
      await db.query(
        `insert into makeover_marks (membership_id, area, checkpoint, level, set_by) values ($1, $2, $3, $4, $5)
         on conflict (membership_id, area, checkpoint) do update set level = excluded.level, set_by = excluded.set_by, updated_at = now()`,
        [m.id, b.area, b.checkpoint, b.level, req.userId],
      );
    }
    return { ok: true };
  });

  /** Make Over потока: дата старта, план и строка по каждому участнику (без самих фото). */
  app.get('/mod/streams/:id/makeover', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireModerator(db, req.userId);
    await requireStreamAccess(db, req.userId, id);
    const [s] = await db.query<{ id: string; name: string; timezone: string; makeover_start: string | null; makeover_plan: unknown }>(
      'select id, name, timezone, makeover_start::text as makeover_start, makeover_plan from streams where id = $1',
      [id],
    );
    const { plan, custom } = streamPlan(s.makeover_plan);
    const members = await db.query<{ id: string; name: string; avatar_path: string | null; season: string | null; season_confirmed: boolean | null; consent: boolean }>(
      `select m.id, u.name, u.avatar_path, p.season, p.season_confirmed, p.photo_consent_at is not null as consent
       from memberships m join users u on u.id = m.user_id left join makeover_profiles p on p.membership_id = m.id
       where m.stream_id = $1 and m.status = 'approved' order by u.name`,
      [id],
    );
    const ids = members.map((m) => m.id);
    const photos = ids.length
      ? await db.query<{ membership_id: string; checkpoint: number; n: number }>(
          'select membership_id, checkpoint, count(*)::int as n from makeover_photos where membership_id = any($1) group by membership_id, checkpoint',
          [ids],
        )
      : [];
    const done = ids.length ? await db.query<{ membership_id: string; day: number; item: number }>('select membership_id, day, item from makeover_done where membership_id = any($1)', [ids]) : [];
    const marks = ids.length
      ? await db.query<{ membership_id: string; area: string; checkpoint: number; level: number }>('select membership_id, area, checkpoint, level from makeover_marks where membership_id = any($1)', [ids])
      : [];
    const day = makeoverDay(s.makeover_start, todayIn(s.timezone));
    return {
      stream: { id: s.id, name: s.name },
      start: s.makeover_start,
      day,
      plan,
      planCustom: custom,
      rows: members.map((m) => {
        const ph = photos.filter((p) => p.membership_id === m.id);
        return {
          membershipId: m.id,
          name: m.name || 'Участник',
          avatarUrl: avatarUrl(m.avatar_path),
          consent: m.consent,
          photos: Object.fromEntries(ph.map((p) => [p.checkpoint, p.n])),
          season: m.season,
          seasonConfirmed: !!m.season_confirmed,
          plan: planProgress(
            plan,
            done.filter((d) => d.membership_id === m.id),
          ),
          index: beautyIndex(marks.filter((x) => x.membership_id === m.id)),
        };
      }),
    };
  });

  /** Дата старта Make Over и план потока. plan: null — вернуть стандартный WOW 14. */
  app.put('/mod/streams/:id/makeover', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(z.object({ start: zDate.nullable().optional(), plan: zPlan.nullable().optional() }), req.body);
    await requireModerator(db, req.userId);
    await requireStreamAccess(db, req.userId, id);
    if (b.start !== undefined) await db.query('update streams set makeover_start = $2 where id = $1', [id, b.start]);
    if (b.plan !== undefined) await db.query('update streams set makeover_plan = $2 where id = $1', [id, b.plan === null ? null : JSON.stringify(b.plan)]);
    return { ok: true };
  });
}
