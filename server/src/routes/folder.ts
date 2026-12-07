/** Папка VP: полезная информация программы. Читают все, кто вошёл; меняют тренер и владелец. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { platformRole } from '../access.js';
import type { Deps } from '../context.js';
import type { Db, Queryable } from '../db/index.js';
import { DEFAULT_FOLDER } from '../folder-default.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { parse, zId } from '../lib/validate.js';

const MAX_SECTIONS = 40;
const zTitle = z.string().trim().min(1).max(120);
const zBody = z.string().max(20000);

type Row = { id: string; title: string; body: string; updated_at: Date };

async function sections(db: Db): Promise<Row[]> {
  let rows = await db.query<Row>('select id, title, body, updated_at from folder_sections order by position, updated_at');
  if (!rows.length) {
    // первое обращение — кладём исходную папку (из PDF); блокировка — чтобы два запроса не положили её дважды
    await db.tx(async (t) => {
      await t.query('lock table folder_sections in exclusive mode');
      const [{ n }] = await t.query<{ n: number }>('select count(*)::int as n from folder_sections');
      if (n) return;
      for (const [i, s] of DEFAULT_FOLDER.entries()) {
        await t.query('insert into folder_sections (position, title, body) values ($1, $2, $3)', [i, s.title, s.body]);
      }
    });
    rows = await db.query<Row>('select id, title, body, updated_at from folder_sections order by position, updated_at');
  }
  return rows;
}

async function requireEditor(db: Queryable, userId: string) {
  if (!(await platformRole(db, userId))) throw forbidden('Менять папку могут тренер и владелец');
}

async function view(db: Db, userId: string) {
  const rows = await sections(db);
  return {
    canEdit: !!(await platformRole(db, userId)),
    updatedAt: rows.reduce<Date | null>((m, r) => (!m || r.updated_at > m ? r.updated_at : m), null),
    sections: rows.map((r) => ({ id: r.id, title: r.title, body: r.body })),
  };
}

export async function folderRoutes(app: FastifyInstance, { db }: Deps) {
  app.get('/folder', async (req) => view(db, req.userId));

  app.post('/folder/sections', async (req) => {
    await requireEditor(db, req.userId);
    const b = parse(z.object({ title: zTitle, body: zBody.default('') }), req.body);
    const rows = await sections(db);
    if (rows.length >= MAX_SECTIONS) throw badRequest('too_many', `Разделов может быть не больше ${MAX_SECTIONS}`);
    const [r] = await db.query<{ id: string }>(
      `insert into folder_sections (position, title, body, updated_by)
       values ((select coalesce(max(position), -1) + 1 from folder_sections), $1, $2, $3) returning id`,
      [b.title, b.body, req.userId],
    );
    return { id: r.id, ...(await view(db, req.userId)) };
  });

  app.put('/folder/sections/:id', async (req) => {
    await requireEditor(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(z.object({ title: zTitle, body: zBody }), req.body);
    const r = await db.query('update folder_sections set title = $2, body = $3, updated_at = now(), updated_by = $4 where id = $1 returning id', [id, b.title, b.body, req.userId]);
    if (!r.length) throw notFound('Раздел не найден');
    return view(db, req.userId);
  });

  app.delete('/folder/sections/:id', async (req) => {
    await requireEditor(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const r = await db.query('delete from folder_sections where id = $1 returning id', [id]);
    if (!r.length) throw notFound('Раздел не найден');
    return view(db, req.userId);
  });

  /** Сдвинуть раздел вверх или вниз по списку. */
  app.post('/folder/sections/:id/move', async (req) => {
    await requireEditor(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const { dir } = parse(z.object({ dir: z.enum(['up', 'down']) }), req.body);
    const rows = await sections(db);
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) throw notFound('Раздел не найден');
    const j = dir === 'up' ? i - 1 : i + 1;
    if (j >= 0 && j < rows.length) {
      [rows[i], rows[j]] = [rows[j], rows[i]];
      await db.tx(async (t) => {
        for (const [k, r] of rows.entries()) await t.query('update folder_sections set position = $2 where id = $1', [r.id, k]);
      });
    }
    return view(db, req.userId);
  });
}
