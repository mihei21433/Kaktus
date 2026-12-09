/**
 * Календарь мероприятий потока. У каждого потока свои даты; виды событий у всех одинаковые.
 * Участник видит календарь своего потока, команда — любого доступного ей потока.
 * Добавлять и менять события может вся команда потока, удалять — тренер и владелец.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { platformRole, requireStreamAccess } from '../access.js';
import { PROGRAM_DAYS, PROGRAM_SIZE, PROGRAM_WEEKDAY, programEvents, streamNumber } from '../calendar-program.js';
import type { Deps } from '../context.js';
import type { Db, Queryable } from '../db/index.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { addDays } from '../lib/time.js';
import { parse, zDate, zId } from '../lib/validate.js';
import { requireMember } from '../membership.js';

export const EVENT_KINDS = ['startup', 'trainer', 'buddy', 'family', 'weekend', 'vector', 'farewell', 'special'] as const;
const MAX_EVENTS = 500;
const MAX_DAYS = 31;

const zEvent = z.object({
  kind: z.enum(EVENT_KINDS),
  title: z.string().trim().min(1).max(80),
  startDate: zDate,
  endDate: zDate.optional(),
  time: z.string().trim().max(40).default(''),
  description: z.string().trim().max(2000).default(''),
});

type Row = { id: string; kind: string; title: string; start_date: string; end_date: string; time: string; description: string };

async function events(db: Db, streamId: string) {
  const rows = await db.query<Row>(
    `select id, kind, title, start_date::text as start_date, end_date::text as end_date, time, description
     from calendar_events where stream_id = $1 order by start_date, time, title`,
    [streamId],
  );
  return rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, startDate: r.start_date, endDate: r.end_date, time: r.time, description: r.description }));
}

async function view(db: Db, userId: string, streamId: string) {
  const [s] = await db.query<{ name: string }>('select name from streams where id = $1', [streamId]);
  const platform = !!(await platformRole(db, userId));
  const [team] = platform ? [{ ok: true }] : await db.query<{ ok: boolean }>('select true as ok from stream_moderators where stream_id = $1 and user_id = $2', [streamId, userId]);
  return { streamId, streamName: s?.name ?? '', canEdit: platform || !!team, canDelete: platform, events: await events(db, streamId) };
}

function checkDates(b: z.infer<typeof zEvent>) {
  const end = b.endDate ?? b.startDate;
  if (end < b.startDate) throw badRequest('bad_dates', 'Дата окончания раньше даты начала');
  const days = (Date.parse(end) - Date.parse(b.startDate)) / 86400000;
  if (days >= MAX_DAYS) throw badRequest('bad_dates', `Событие может длиться не больше ${MAX_DAYS} дней`);
  return end;
}

export async function calendarRoutes(app: FastifyInstance, { db }: Deps) {
  /** Участник: календарь своего потока. */
  app.get('/calendar', async (req) => {
    const { stream } = await requireMember(db, req.userId);
    return view(db, req.userId, stream.id);
  });

  /** Команда: календарь потока. */
  app.get('/mod/streams/:id/calendar', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireStreamAccess(db, req.userId, id);
    return view(db, req.userId, id);
  });

  /** Добавлять и менять события — вся команда потока. */
  async function requireEditor(userId: string, streamId: string) {
    await requireStreamAccess(db, userId, streamId);
  }

  /** Удалять события — тренер и владелец. */
  async function requireEventRemover(userId: string, streamId: string) {
    if (!(await platformRole(db, userId))) throw forbidden('Удалить событие могут тренер и владелец');
    await requireStreamAccess(db, userId, streamId);
  }

  async function streamOf(eventId: string) {
    const [e] = await db.query<{ stream_id: string }>('select stream_id from calendar_events where id = $1', [eventId]);
    if (!e) throw notFound('Событие не найдено');
    return e.stream_id;
  }

  app.post('/mod/streams/:id/calendar', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireEditor(req.userId, id);
    const b = parse(zEvent, req.body);
    const end = checkDates(b);
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from calendar_events where stream_id = $1', [id]);
    if (n >= MAX_EVENTS) throw badRequest('too_many', `В календаре может быть не больше ${MAX_EVENTS} событий`);
    await db.query(
      `insert into calendar_events (stream_id, kind, title, start_date, end_date, time, description, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, b.kind, b.title, b.startDate, end, b.time, b.description, req.userId],
    );
    return view(db, req.userId, id);
  });

  app.put('/mod/calendar/:eventId', async (req) => {
    const { eventId } = parse(z.object({ eventId: zId }), req.params);
    const streamId = await streamOf(eventId);
    await requireEditor(req.userId, streamId);
    const b = parse(zEvent, req.body);
    const end = checkDates(b);
    await db.query(
      `update calendar_events set kind = $2, title = $3, start_date = $4, end_date = $5, time = $6, description = $7, updated_at = now()
       where id = $1`,
      [eventId, b.kind, b.title, b.startDate, end, b.time, b.description],
    );
    return view(db, req.userId, streamId);
  });

  app.delete('/mod/calendar/:eventId', async (req) => {
    const { eventId } = parse(z.object({ eventId: zId }), req.params);
    const streamId = await streamOf(eventId);
    await requireEventRemover(req.userId, streamId);
    await db.query('delete from calendar_events where id = $1', [eventId]);
    return view(db, req.userId, streamId);
  });

  /** Образец программы: сколько событий и до какого дня, если I Weekend начнётся в start. */
  app.get('/mod/streams/:id/calendar/program', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const { start } = parse(z.object({ start: zDate }), req.query);
    await requireEditor(req.userId, id);
    const [s] = await db.query<{ name: string }>('select name from streams where id = $1', [id]);
    const events = programEvents(start, streamNumber(s.name));
    return { count: PROGRAM_SIZE, startDate: start, endDate: addDays(start, PROGRAM_DAYS - 1), weekday: PROGRAM_WEEKDAY, sample: events.slice(0, 3).map((e) => e.title) };
  });

  async function insertAll(t: Queryable, streamId: string, userId: string, list: z.infer<typeof zEvent>[]) {
    for (const e of list) {
      await t.query(
        `insert into calendar_events (stream_id, kind, title, start_date, end_date, time, description, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [streamId, e.kind, e.title, e.startDate, e.endDate ?? e.startDate, e.time ?? '', e.description ?? '', userId],
      );
    }
  }

  /** Вставить программу: I Weekend начинается в startDate; replace — сначала убрать все события потока. */
  app.post('/mod/streams/:id/calendar/program', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(z.object({ startDate: zDate, mode: z.enum(['add', 'replace']) }), req.body);
    await requireEditor(req.userId, id);
    const [s] = await db.query<{ name: string }>('select name from streams where id = $1', [id]);
    const list = programEvents(b.startDate, streamNumber(s.name)).map((e) => ({ ...e, description: '' }));
    await db.tx(async (t) => {
      if (b.mode === 'replace') await t.query('delete from calendar_events where stream_id = $1', [id]);
      const [{ n }] = await t.query<{ n: number }>('select count(*)::int as n from calendar_events where stream_id = $1', [id]);
      if (n + list.length > MAX_EVENTS) throw badRequest('too_many', `В календаре может быть не больше ${MAX_EVENTS} событий`);
      await insertAll(t, id, req.userId, list);
    });
    return view(db, req.userId, id);
  });

  /** Вернуть календарь к сохранённому состоянию — для «Отменить» после вставки программы. */
  app.put('/mod/streams/:id/calendar', async (req) => {
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(z.object({ events: z.array(zEvent).max(MAX_EVENTS) }), req.body);
    await requireEditor(req.userId, id);
    for (const e of b.events) checkDates(e);
    await db.tx(async (t) => {
      await t.query('delete from calendar_events where stream_id = $1', [id]);
      await insertAll(t, id, req.userId, b.events);
    });
    return view(db, req.userId, id);
  });
}
