/**
 * Календарь мероприятий потока. У каждого потока свои даты; виды событий у всех одинаковые.
 * Участник видит календарь своего потока, команда — любого доступного ей потока.
 * Добавлять, менять и удалять события могут только тренер и владелец.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { platformRole, requireStreamAccess } from '../access.js';
import type { Deps } from '../context.js';
import type { Db } from '../db/index.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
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
  return { streamId, streamName: s?.name ?? '', canEdit: !!(await platformRole(db, userId)), events: await events(db, streamId) };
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

  async function requireEditor(userId: string, streamId: string) {
    if (!(await platformRole(db, userId))) throw forbidden('Менять календарь могут тренер и владелец');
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
    await requireEditor(req.userId, streamId);
    await db.query('delete from calendar_events where id = $1', [eventId]);
    return view(db, req.userId, streamId);
  });
}
