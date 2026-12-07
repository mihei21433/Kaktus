/**
 * Make Over: фото по контрольным дням, цветотип, план WOW 14, индекс образа.
 * Фото видят только сам участник и команда его потока; каждый просмотр командой — в журнале доступа участника.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireModerator, requireStreamAccess } from '../access.js';
import type { Deps } from '../context.js';
import { ApiError, badRequest, conflict, notFound } from '../lib/errors.js';
import { todayIn } from '../lib/time.js';
import { parse, zDate, zId } from '../lib/validate.js';
import {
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
import { logAccess } from './analyses.js';

const zCheckpoint = z.coerce.number().int().refine((n) => (CHECKPOINTS as readonly number[]).includes(n), 'Нет такого контрольного дня');
const zPlan = z
  .array(
    z.object({
      title: z.string().trim().min(1, 'У дня нужно название').max(80),
      items: z.array(z.string().trim().min(1).max(240)).min(1, 'В каждом дне нужен хотя бы один пункт').max(MAX_ITEMS),
    }),
  )
  .length(PLAN_DAYS, `В плане ${PLAN_DAYS} дней`);

export async function makeoverRoutes(app: FastifyInstance, { db, files, auth }: Deps) {
  /* ---------- Участник ---------- */

  app.get('/me/makeover', async (req) => {
    const { membership, stream } = await requireMember(db, req.userId);
    return buildMakeover(db, auth, membership.id, stream.id, todayIn(stream.timezone));
  });

  /** Согласие на фото: без него загрузить фото нельзя. */
  app.post('/me/makeover/consent', async (req) => {
    const { membership } = await requireMember(db, req.userId);
    await db.query(
      `insert into makeover_profiles (membership_id, photo_consent_at) values ($1, now())
       on conflict (membership_id) do update set photo_consent_at = coalesce(makeover_profiles.photo_consent_at, now()), updated_at = now()`,
      [membership.id],
    );
    return { ok: true };
  });

  /** Отозвать согласие: все фото Make Over удаляются с сервера. */
  app.delete('/me/makeover/consent', async (req) => {
    const { membership } = await requireMember(db, req.userId);
    const removed = await db.query<{ file_path: string }>('delete from makeover_photos where membership_id = $1 returning file_path', [membership.id]);
    for (const p of removed) await files.remove(p.file_path);
    await db.query('update makeover_profiles set photo_consent_at = null, updated_at = now() where membership_id = $1', [membership.id]);
    return { ok: true, removed: removed.length };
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

  /** Make Over участника для тренера: фото, цветотип, план, индекс. Просмотр — в журнал доступа участника. */
  app.get('/mod/members/:id/makeover', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const m = await memberForTeam(req.userId, id);
    const data = await buildMakeover(db, auth, m.id, m.stream_id, todayIn(m.timezone));
    if (data.photos.length) await logAccess(db, req.userId, m.id, 'makeover');
    return data;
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
