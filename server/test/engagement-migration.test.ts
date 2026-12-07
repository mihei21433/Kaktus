/** Миграция 023: цель «Вовлечение» в текущих (неархивных) потоках и у их участников. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';

import { Db, migrate, openDb, splitSql } from '../src/db/index.js';

let db: Db;
const sql = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/db/migrations/023_engagement_goal.sql'), 'utf8');

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  db = await openDb({ url });
  if (url) await db.query('drop schema public cascade; create schema public');
  await migrate(db);
});
after(async () => db.close());

describe('Миграция «Вовлечение»', () => {
  it('добавляет цель в активные потоки один раз, архив не трогает', async () => {
    const mk = async (code: string, archived: boolean, phone: string) => {
      const [u] = await db.query<{ id: string }>(`insert into users (phone) values ($1) returning id`, [phone]);
      const [s] = await db.query<{ id: string }>(
        `insert into streams (name, code, owner_id, start_date, duration_days, goal_deadline, archived_at, modules, norms)
         values ($1, $1, $2, '2026-12-01', 90, '2027-02-28', $3, '{}', '[]') returning id`,
        [code, u.id, archived ? new Date() : null],
      );
      await db.query(`insert into stream_goals (stream_id, title, color, hint, position) values ($1, 'Здоровье', '#4FC879', '', 0)`, [s.id]);
      const [m] = await db.query<{ id: string }>(`insert into memberships (user_id, stream_id, status) values ($1, $2, 'approved') returning id`, [u.id, s.id]);
      return { s: s.id, m: m.id };
    };
    const live = await mk('LIVE01', false, '+77050000001');
    const old = await mk('OLD001', true, '+77050000002');
    const run = async () => {
      for (const stmt of splitSql(sql)) await db.query(stmt);
    };
    await run();
    await run(); // повторный запуск ничего не дублирует
    const goals = async (m: string) => (await db.query<{ title: string }>('select title from goals where membership_id = $1 order by position', [m])).map((r) => r.title);
    assert.deepEqual(await goals(live.m), ['Вовлечение']);
    assert.deepEqual(await goals(old.m), []);
    const sg = await db.query('select 1 from stream_goals where stream_id = $1', [live.s]);
    assert.equal(sg.length, 2);
  });
});
