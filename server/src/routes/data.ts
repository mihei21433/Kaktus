/** Ежедневные данные участника. Идентификаторы новых записей присылает приложение (UUID) — повтор запроса безопасен. */
import type { Readable } from 'node:stream';

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import type { Deps } from '../context.js';
import type { Queryable } from '../db/index.js';
import { AUDIO_TYPES } from '../files.js';
import { ApiError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { parseSteps } from '../recognition/blank.js';
import { imageText, OcrError } from '../recognition/ocr.js';
import { addDays, todayIn } from '../lib/time.js';
import { parse, zDate, zId, zText } from '../lib/validate.js';
import { requireMember } from '../membership.js';
import { streamRating } from '../rating.js';

const zCriteria = z.array(z.object({ id: z.string().min(1).max(40), text: zText(200).min(1), done: z.boolean() })).max(20);

/** Проверка даты: не раньше `back` дней назад и не позже `ahead` дней вперёд по времени потока. */
function checkDate(date: string, tz: string, back: number, ahead: number) {
  const today = todayIn(tz);
  if (date < addDays(today, -back) || date > addDays(today, ahead)) {
    throw badRequest('bad_date', 'Эту дату сейчас изменить нельзя');
  }
}

async function ownGoal(q: Queryable, membershipId: string, goalId: string) {
  const [g] = await q.query<{ id: string; custom: boolean }>('select id, custom from goals where id = $1 and membership_id = $2', [goalId, membershipId]);
  if (!g) throw notFound('Цель не найдена');
  return g;
}

const dayPassed = () => forbidden('День прошёл — шаги этого дня изменить нельзя');
const alreadySent = () => new ApiError(409, 'statement_sent', 'Заявление на этот день уже отправлено — изменить его нельзя');

export async function dataRoutes(app: FastifyInstance, { db, files, auth, cfg }: Deps) {
  /* --- Задачи --- */
  app.post('/me/tasks', async (req) => {
    const b = parse(
      z.object({
        id: zId,
        goalId: zId,
        text: zText(300).min(1),
        date: zDate,
        repeatDaily: z.boolean().default(false),
        minValue: z.number().nonnegative().max(1e9).optional(),
        unit: zText(20).optional(),
      }),
      req.body,
    );
    const { membership, stream } = await requireMember(db, req.userId);
    if (b.date < todayIn(stream.timezone)) throw dayPassed();
    checkDate(b.date, stream.timezone, 0, 60);
    await ownGoal(db, membership.id, b.goalId);
    await db.query(
      `insert into tasks (id, membership_id, goal_id, text, date, repeat_daily, min_value, unit)
       values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (id) do nothing`,
      [b.id, membership.id, b.goalId, b.text, b.date, b.repeatDaily, b.minValue ?? null, b.unit ?? null],
    );
    return { ok: true };
  });

  /**
   * Удалить свой шаг. Прошедшие дни закрыты: разовый шаг прошедшего дня удалить нельзя;
   * шаг «каждый день», начатый раньше, перестаёт появляться с сегодняшнего дня, а история остаётся.
   */
  app.delete('/me/tasks/:id', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const { membership, stream } = await requireMember(db, req.userId);
    const [t] = await db.query<{ from_moderator: boolean; date: string; repeat_daily: boolean }>(
      'select from_moderator, date::text as date, repeat_daily from tasks where id = $1 and membership_id = $2 and deleted_at is null',
      [id, membership.id],
    );
    if (!t) throw notFound('Задача не найдена');
    if (t.from_moderator) throw forbidden('Задачу поставил модератор — удалить её нельзя');
    const today = todayIn(stream.timezone);
    if (t.date >= today) {
      await db.query('update tasks set deleted_at = now() where id = $1', [id]);
      return { ok: true };
    }
    if (!t.repeat_daily) throw dayPassed();
    await db.query('update tasks set end_date = $2 where id = $1 and (end_date is null or end_date > $2)', [id, addDays(today, -1)]);
    return { ok: true, endDate: addDays(today, -1) };
  });

  app.put('/me/tasks/:id/completions/:date', async (req) => {
    const p = parse(z.object({ id: zId, date: zDate }), req.params);
    const b = parse(z.object({ done: z.boolean() }), req.body);
    const { membership, stream } = await requireMember(db, req.userId);
    // отмечать можно только сегодняшние шаги: прошедший день закрыт, будущий ещё не наступил
    if (p.date < todayIn(stream.timezone)) throw dayPassed();
    checkDate(p.date, stream.timezone, 0, 0);
    const [t] = await db.query('select 1 from tasks where id = $1 and membership_id = $2 and deleted_at is null', [p.id, membership.id]);
    if (!t) throw notFound('Задача не найдена');
    await db.query(
      `insert into task_completions (task_id, date, done) values ($1, $2, $3)
       on conflict (task_id, date) do update set done = excluded.done, updated_at = now()`,
      [p.id, p.date, b.done],
    );
    return { ok: true };
  });

  /* --- Утреннее заявление --- */
  app.put('/me/statements/:date', async (req) => {
    const { date } = parse(z.object({ date: zDate }), req.params);
    const b = parse(z.object({ text: zText(2000).min(1) }), req.body);
    const { membership, stream } = await requireMember(db, req.userId);
    if (!stream.modules || !(stream.modules as { statements?: boolean }).statements) throw forbidden('Раздел выключен модератором');
    checkDate(date, stream.timezone, 1, 0);
    // заявление отправляется один раз: переписать или заменить его нельзя
    const rows = await db.query(
      `insert into statements (membership_id, date, text, kind) values ($1, $2, $3, 'text')
       on conflict (membership_id, date) do nothing returning 1`,
      [membership.id, date, b.text],
    );
    if (!rows.length) throw alreadySent();
    return { ok: true };
  });

  /**
   * Голосовое заявление: тело запроса — аудиофайл любой длины, длительность в ?duration= (секунды).
   * Ограничения для человека нет; технический предел размера — cfg.voiceMaxBytes.
   */
  app.put('/me/statements/:date/voice', async (req) => {
    const { date } = parse(z.object({ date: zDate }), req.params);
    const { duration } = parse(z.object({ duration: z.coerce.number().int().min(1).max(24 * 3600) }), req.query);
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const ext = AUDIO_TYPES[type];
    if (!ext) throw new ApiError(415, 'bad_audio', 'Неподдерживаемый формат записи');
    const { membership, stream } = await requireMember(db, req.userId);
    if (!(stream.modules as { statements?: boolean }).statements) throw forbidden('Раздел выключен модератором');
    checkDate(date, stream.timezone, 1, 0);
    const [exists] = await db.query('select 1 from statements where membership_id = $1 and date = $2', [membership.id, date]);
    if (exists) throw alreadySent();
    let saved: { rel: string; bytes: number };
    try {
      saved = await files.saveVoiceStream(membership.id, date, ext, req.body as Readable, cfg.voiceMaxBytes);
    } catch (e) {
      if ((e as { code?: string }).code === 'TOO_LARGE') {
        throw new ApiError(413, 'audio_too_large', `Запись слишком большая (больше ${Math.round(cfg.voiceMaxBytes / 1048576)} МБ)`);
      }
      throw e;
    }
    if (saved.bytes < 100) {
      await files.remove(saved.rel);
      throw badRequest('empty_audio', 'Запись пустая — попробуйте ещё раз');
    }
    const rel = saved.rel;
    const rows = await db.query(
      `insert into statements (membership_id, date, text, kind, audio_path, duration_sec) values ($1, $2, '', 'voice', $3, $4)
       on conflict (membership_id, date) do nothing returning 1`,
      [membership.id, date, rel, duration],
    );
    if (!rows.length) {
      await files.remove(rel);
      throw alreadySent();
    }
    return { ok: true, durationSec: duration };
  });

  app.get('/me/statements/:date/audio-link', async (req) => {
    const { date } = parse(z.object({ date: zDate }), req.params);
    const { membership } = await requireMember(db, req.userId);
    const [s] = await db.query<{ audio_path: string | null }>('select audio_path from statements where membership_id = $1 and date = $2', [membership.id, date]);
    if (!s?.audio_path) throw notFound('Записи нет');
    return { url: `/v1/audio/${await auth.audioToken(membership.id, date)}` };
  });

  app.get('/me/statements/:date/audio', async (req, reply) => {
    const { date } = parse(z.object({ date: zDate }), req.params);
    const { membership } = await requireMember(db, req.userId);
    const [s] = await db.query<{ audio_path: string | null }>('select audio_path from statements where membership_id = $1 and date = $2', [membership.id, date]);
    if (!s?.audio_path || !(await files.exists(s.audio_path))) throw notFound('Записи нет');
    const f = files.open(s.audio_path);
    return reply.header('Content-Type', f.type).header('Cache-Control', 'private, no-store').send(f.stream);
  });

  /** Отправленное заявление не удаляется и не переписывается (старые версии приложения просили об этом). */
  app.delete('/me/statements/:date', async (req) => {
    parse(z.object({ date: zDate }), req.params);
    await requireMember(db, req.userId);
    throw alreadySent();
  });

  /* --- Шаги и нормативы --- */
  app.put('/me/steps/:date', async (req) => {
    const { date } = parse(z.object({ date: zDate }), req.params);
    const b = parse(
      z.object({
        count: z.number().int().min(0).max(200_000),
        source: z.enum(['manual', 'screenshot', 'health_connect', 'apple_health']).default('manual'),
        origin: z.string().regex(/^[a-zA-Z0-9._-]{1,120}$/).optional(),
      }),
      req.body,
    );
    const { membership, stream } = await requireMember(db, req.userId);
    // Шаги из телефона досылаются за неделю (приложение могли не открывать), вручную — только за сегодня и вчера
    const fromPhone = b.source === 'health_connect' || b.source === 'apple_health';
    checkDate(date, stream.timezone, fromPhone ? 7 : 1, 0);
    await db.query(
      `insert into steps (membership_id, date, count, source, origin) values ($1, $2, $3, $4, $5)
       on conflict (membership_id, date) do update set count = excluded.count, source = excluded.source, origin = excluded.origin, updated_at = now()`,
      [membership.id, date, b.count, b.source, fromPhone ? (b.origin ?? null) : null],
    );
    return { ok: true };
  });

  /** Рейтинг шагов потока за эту или прошлую неделю. */
  app.get('/me/rating', async (req) => {
    const { week } = parse(z.object({ week: z.enum(['current', 'previous']).default('current') }), req.query);
    const { membership, stream } = await requireMember(db, req.userId);
    const modules = (stream.modules ?? {}) as { steps?: boolean; rating?: boolean };
    if (modules.steps === false || modules.rating === false) throw forbidden('Рейтинг выключен модератором');
    return streamRating(db, stream, week, membership.id);
  });

  /** Шаги со скриншота шагомера: картинка не сохраняется, число участник подтверждает сам. */
  app.post('/me/steps/recognize', { bodyLimit: 15 * 1024 * 1024, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    await requireMember(db, req.userId);
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new ApiError(415, 'bad_file', 'Нужен скриншот: JPG или PNG');
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || body.length < 100) throw badRequest('empty_file', 'Файл пустой');
    try {
      return parseSteps(await imageText(body));
    } catch (e) {
      if (e instanceof OcrError) throw new ApiError(e.code === 'unavailable' ? 503 : 415, e.code === 'unavailable' ? 'ocr_unavailable' : 'bad_file', e.message);
      throw e;
    }
  });

  app.put('/me/fitness/:date/:normId', async (req) => {
    const p = parse(z.object({ date: zDate, normId: z.string().min(1).max(40) }), req.params);
    const b = parse(z.object({ value: z.number().min(0).max(100_000) }), req.body);
    const { membership, stream } = await requireMember(db, req.userId);
    checkDate(p.date, stream.timezone, 1, 0);
    const norms = (stream.norms as { id: string }[]) ?? [];
    if (!norms.some((n) => n.id === p.normId)) throw notFound('Такого норматива в потоке нет');
    await db.query(
      `insert into fitness (membership_id, date, norm_id, value) values ($1, $2, $3, $4)
       on conflict (membership_id, date, norm_id) do update set value = excluded.value`,
      [membership.id, p.date, p.normId, b.value],
    );
    return { ok: true };
  });

  /* --- Цели --- */
  app.put('/me/goals/:id', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(
      z.object({ result: zText(300).optional(), criteria: zCriteria.optional(), splitWeekly: z.boolean().optional(), title: zText(60).min(1).optional() }),
      req.body,
    );
    const { membership } = await requireMember(db, req.userId);
    const g = await ownGoal(db, membership.id, id);
    if (b.title !== undefined && !g.custom) throw forbidden('Название цели задаёт модератор');
    if (b.result !== undefined) {
      const [rule] = await db.query<{ editable: boolean; result: string }>(
        'select sg.editable, g.result from goals g join stream_goals sg on sg.id = g.stream_goal_id where g.id = $1',
        [id],
      );
      if (rule && !rule.editable && rule.result && rule.result !== b.result) throw forbidden('Результат этой цели менять нельзя — так решил модератор потока');
    }
    await db.query(
      `update goals set
         result = coalesce($2, result),
         criteria = coalesce($3::jsonb, criteria),
         split_weekly = coalesce($4, split_weekly),
         title = coalesce($5, title)
       where id = $1`,
      [id, b.result ?? null, b.criteria ? JSON.stringify(b.criteria) : null, b.splitWeekly ?? null, b.title ?? null],
    );
    return { ok: true };
  });

  app.post('/me/goals', async (req) => {
    const b = parse(z.object({ id: zId, title: zText(60).min(1), result: zText(300).min(1) }), req.body);
    const { membership, stream } = await requireMember(db, req.userId);
    if (stream.allow_custom_goals === false) throw forbidden('В этом потоке свои цели создавать нельзя');
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from goals where membership_id = $1 and custom', [membership.id]);
    if (n >= 5) throw badRequest('too_many_goals', 'Своих целей может быть не больше пяти');
    await db.query(
      `insert into goals (id, membership_id, title, color, result, custom, position)
       values ($1, $2, $3, '#9AA6B2', $4, true, 100) on conflict (id) do nothing`,
      [b.id, membership.id, b.title, b.result],
    );
    return { ok: true };
  });

  app.post('/me/interim', async (req) => {
    const b = parse(
      z.object({
        id: zId,
        goalId: zId,
        horizon: z.string().min(1).max(40),
        text: zText(200).min(1),
        target: z.number().positive().max(1e9).optional(),
        unit: zText(20).optional(),
      }),
      req.body,
    );
    const { membership, stream } = await requireMember(db, req.userId);
    const horizons = (stream.horizons as { id: string; enabled: boolean }[]) ?? [];
    if (!horizons.some((h) => h.id === b.horizon && h.enabled)) throw badRequest('bad_horizon', 'Этот срок выключен модератором');
    await ownGoal(db, membership.id, b.goalId);
    await db.query(
      `insert into interim_goals (id, membership_id, goal_id, horizon, text, target, unit, start_date)
       values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (id) do nothing`,
      [b.id, membership.id, b.goalId, b.horizon, b.text, b.target ?? null, b.unit ?? null, todayIn(stream.timezone)],
    );
    return { ok: true };
  });

  app.put('/me/interim/:id', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(z.object({ progress: z.number().min(0).max(1e9) }), req.body);
    const { membership } = await requireMember(db, req.userId);
    const [r] = await db.query('update interim_goals set progress = $3 where id = $1 and membership_id = $2 returning id', [id, membership.id, b.progress]);
    if (!r) throw notFound('Цель не найдена');
    return { ok: true };
  });
}
