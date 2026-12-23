/** API модератора: потоки, заявки, участники. Экраны модератора — этап 4. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { canAssign, canManage, myRoleSql, platformRole, RANK, requireArchiver, requireModerator, requireOwner, requirePlatformStaff, requireProgramEditor, requireStreamAccess, streamRole, type StreamRole, visibleStream } from '../access.js';
import type { Deps } from '../context.js';
import type { Queryable } from '../db/index.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { todayIn } from '../lib/time.js';
import { parse, zDate, zId, zText } from '../lib/validate.js';
import { streamCode as newStreamCode } from '../lib/crypto.js';
import QRCode from 'qrcode';

import { attentionForStream, attentionList } from '../attention.js';
import { streamRating } from '../rating.js';
import { FEEDBACK_COLS, feedbackView, type FeedbackRow, memberStats, MemberLabel, REACTIONS } from '../stats.js';
import { logAccess } from './analyses.js';
import { createStream, seedMemberGoals, STREAM_SELECT, StreamRow, streamView } from '../streams.js';
import { avatarUrl } from '../people.js';
import { findOrCreateUser } from '../users.js';
import { randomBytes } from 'node:crypto';
import { prepareAppReview } from '../app-review.js';
import { DEFAULT_PARAMS, loadTestStatus, startLoadTest, stopLoadTest } from '../load-test.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

type Decision = 'approve' | 'reject' | 'block' | 'unblock';
const TRANSITIONS: Record<Decision, { from: string[]; to: string }> = {
  approve: { from: ['pending'], to: 'approved' },
  reject: { from: ['pending'], to: 'rejected' },
  block: { from: ['approved'], to: 'blocked' },
  unblock: { from: ['blocked'], to: 'approved' },
};

/** Общая логика решения по участию — используется и API, и командой admin. */
export async function decideMembership(q: Queryable, membershipId: string, decision: Decision, byUserId: string | null) {
  const [m] = await q.query<{ id: string; status: string; stream_id: string; user_id: string }>(
    'select id, status, stream_id, user_id from memberships where id = $1 for update',
    [membershipId],
  );
  if (!m) throw notFound('Заявка не найдена');
  const t = TRANSITIONS[decision];
  if (!t.from.includes(m.status)) throw conflict('bad_status', `Нельзя: текущий статус «${m.status}»`);
  await q.query('update memberships set status = $2, decided_at = now(), decided_by = $3 where id = $1', [m.id, t.to, byUserId]);
  if (decision === 'approve') await seedMemberGoals(q, m.id, m.stream_id);
  return { userId: m.user_id, streamId: m.stream_id, status: t.to };
}

const PUSH_TEXT: Partial<Record<Decision, [string, string]>> = {
  approve: ['Заявка одобрена', 'Добро пожаловать в поток! Откройте приложение, чтобы начать.'],
  reject: ['Заявка отклонена', 'Модератор отклонил заявку. Откройте приложение, чтобы ввести другой код.'],
};

export async function moderatorRoutes(app: FastifyInstance, { db, push, files, auth, cfg }: Deps) {
  app.post('/mod/streams', async (req) => {
    await requireModerator(db, req.userId);
    await requirePlatformStaff(db, req.userId);
    const b = parse(
      z.object({
        name: zText(80).min(1),
        durationDays: z.number().int().min(1).max(365).default(90),
        requireApproval: z.boolean().default(true),
        startDate: zDate.optional(),
      }),
      req.body,
    );
    const s = await db.tx((q) =>
      createStream(q, {
        name: b.name,
        ownerId: req.userId,
        startDate: b.startDate ?? todayIn('Asia/Almaty'),
        durationDays: b.durationDays,
        requireApproval: b.requireApproval,
      }),
    );
    const [row] = await db.query<StreamRow>(`${STREAM_SELECT} where s.id = $1`, [s.id]);
    return streamView(row);
  });

  app.get('/mod/streams', async (req) => {
    await requireModerator(db, req.userId);
    const { archived } = parse(z.object({ archived: z.enum(['true', 'false']).default('false') }), req.query);
    const rows = await db.query<StreamRow & { members: number; pending: number; my_role: string }>(
      `${STREAM_SELECT.replace('from streams s', `, ${myRoleSql('$1')} as my_role, (select count(*)::int from memberships m where m.stream_id = s.id and m.status in ('approved','blocked')) as members,
         (select count(*)::int from memberships m where m.stream_id = s.id and m.status = 'pending') as pending
       from streams s`)}
       where ${visibleStream('$1', archived === 'true')}
       order by s.created_at desc`,
      [req.userId],
    );
    return rows.map((r) => ({ ...streamView(r), myRole: r.my_role, members: r.members, pending: r.pending, archivedAt: r.archived_at }));
  });

  /** Приглашение в поток: ссылка и QR-код (картинка PNG). Ссылка ведёт в веб-версию, оттуда — в приложение. */
  app.get('/mod/streams/:id/invite', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireStreamAccess(db, req.userId, id);
    const [s] = await db.query<{ code: string; name: string }>('select code, name from streams where id = $1', [id]);
    const url = `${cfg.appUrl}/invite?code=${encodeURIComponent(s.code)}`;
    const qr = await QRCode.toDataURL(url, { margin: 2, width: 720, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
    return { url, code: s.code, name: s.name, qr };
  });

  /** Архив: поток пропадает из списков, вступить нельзя, напоминания не идут. Данные сохраняются, можно вернуть. */
  app.post('/mod/streams/:id/archive', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireStreamAccess(db, req.userId, id);
    await requireArchiver(db, req.userId);
    await db.query('update streams set archived_at = coalesce(archived_at, now()), archived_by = $2 where id = $1', [id, req.userId]);
    return { ok: true };
  });

  app.post('/mod/streams/:id/unarchive', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireStreamAccess(db, req.userId, id);
    await requireArchiver(db, req.userId);
    await db.query('update streams set archived_at = null, archived_by = null where id = $1', [id]);
    return { ok: true };
  });

  /** Удалить поток навсегда — только владелец, с вводом названия. Удаляются все данные участников потока и их файлы. */
  app.delete('/mod/streams/:id', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const { confirmName } = parse(z.object({ confirmName: z.string().max(200) }), req.body ?? {});
    await requireStreamAccess(db, req.userId, id);
    if ((await platformRole(db, req.userId)) !== 'owner') throw forbidden('Удалить поток может только владелец');
    const [s] = await db.query<{ name: string }>('select name from streams where id = $1', [id]);
    if (confirmName.trim().toLowerCase() !== s.name.trim().toLowerCase()) throw badRequest('confirm_name', 'Название не совпадает — поток не удалён');
    const members = await db.query<{ id: string }>('select id from memberships where stream_id = $1', [id]);
    await db.query('delete from streams where id = $1', [id]);
    for (const m of members) await files.removeMembership(m.id);
    return { ok: true, members: members.length };
  });

  app.get('/mod/streams/:id/memberships', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const { status } = parse(z.object({ status: z.enum(['pending', 'approved', 'rejected', 'blocked']).optional() }), req.query);
    await requireStreamAccess(db, req.userId, id);
    return db.query(
      `select m.id, m.status, m.requested_at as "requestedAt", m.decided_at as "decidedAt",
              u.name, coalesce(u.contact_phone, u.phone) as phone, u.email
       from memberships m join users u on u.id = m.user_id
       where m.stream_id = $1 and ($2::text is null or m.status = $2)
       order by m.requested_at desc`,
      [id, status ?? null],
    );
  });

  app.post('/mod/memberships/:id/:decision', async (req) => {
    await requireModerator(db, req.userId);
    const p = parse(z.object({ id: zId, decision: z.enum(['approve', 'reject', 'block', 'unblock']) }), req.params);
    const res = await db.tx(async (q) => {
      const [m] = await q.query<{ stream_id: string }>('select stream_id from memberships where id = $1', [p.id]);
      if (!m) throw notFound('Заявка не найдена');
      await requireStreamAccess(q, req.userId, m.stream_id);
      return decideMembership(q, p.id, p.decision, req.userId);
    });
    const text = PUSH_TEXT[p.decision];
    if (text) await push.notifyUser(res.userId, text[0], text[1], { type: 'membership', status: res.status });
    return { ok: true, status: res.status };
  });

  /* ---------- Этап 4: кабинет модератора ---------- */

  const modStreams = (userId: string) =>
    db.query<StreamRow & { require_approval: boolean; created_at: Date; my_role: string }>(
      `${STREAM_SELECT.replace('from streams s', `, s.created_at, ${myRoleSql('$1')} as my_role from streams s`)}
       where ${visibleStream('$1')}
       order by s.created_at desc`,
      [userId],
    );

  async function streamMembers(streamId: string) {
    return db.query<{ id: string; status: string; decided_at: Date | null; requested_at: Date; name: string; phone: string | null; email: string | null; avatar_path: string | null }>(
      `select m.id, m.status, m.decided_at, m.requested_at, u.name, coalesce(u.contact_phone, u.phone) as phone, u.email, u.avatar_path
       from memberships m join users u on u.id = m.user_id
       where m.stream_id = $1 and m.status in ('approved', 'blocked') order by u.name, m.requested_at`,
      [streamId],
    );
  }

  const displayName = (r: { name: string; phone: string | null; email: string | null }) => r.name || r.phone || r.email || 'Участник';

  app.get('/mod/overview', async (req) => {
    await requireModerator(db, req.userId);
    const streams = await modStreams(req.userId);
    const out = [];
    let totalMembers = 0;
    let attention = 0;
    for (const s of streams) {
      const members = await streamMembers(s.id);
      const stats = await memberStats(db, members.filter((m) => m.status === 'approved'), s);
      const counts: Record<MemberLabel, number> = { on_plan: 0, behind: 0, no_reports: 0, new: 0 };
      for (const st of stats.values()) counts[st.label]++;
      const [{ pending }] = await db.query<{ pending: number }>(
        `select count(*)::int as pending from memberships where stream_id = $1 and status = 'pending'`,
        [s.id],
      );
      const write = (await attentionForStream(db, s, stats)).filter((i) => !i.contactedAt && i.reasons[0].level !== 'praise').length;
      totalMembers += members.length;
      attention += counts.behind + counts.no_reports;
      out.push({ ...streamView(s), myRole: s.my_role, requireApproval: s.require_approval, members: members.length, pending, counts, write });
    }
    return { streams: out, totals: { members: totalMembers, attention } };
  });

  app.get('/mod/requests', async (req) => {
    await requireModerator(db, req.userId);
    const { status } = parse(z.object({ status: z.enum(['pending', 'approved', 'rejected']).default('pending') }), req.query);
    const rows = await db.query<{ id: string; status: string; requested_at: Date; decided_at: Date | null; name: string; phone: string | null; email: string | null; avatar_path: string | null; stream_name: string; stream_code: string }>(
      `select m.id, m.status, m.requested_at, m.decided_at, u.name, coalesce(u.contact_phone, u.phone) as phone, u.email, u.avatar_path, s.name as stream_name, s.code as stream_code
       from memberships m join users u on u.id = m.user_id join streams s on s.id = m.stream_id
       where ${visibleStream('$1')} and m.status = $2 order by coalesce(m.decided_at, m.requested_at) desc limit 200`,
      [req.userId, status],
    );
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      name: displayName(r),
      contact: r.phone ?? r.email,
      avatarUrl: avatarUrl(r.avatar_path),
      streamName: r.stream_name,
      streamCode: r.stream_code,
      requestedAt: r.requested_at,
      decidedAt: r.decided_at,
    }));
  });

  /** Экран потока плитками: день программы, кто как идёт и что сейчас требует действия в каждом разделе. */
  app.get('/mod/streams/:id/hub', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const myRole = await streamRole(db, req.userId, id);
    const [s] = await db.query<StreamRow & { require_approval: boolean; makeover_start: string | null }>(
      `${STREAM_SELECT.replace('from streams s', ', s.makeover_start::text as makeover_start from streams s')} where s.id = $1`,
      [id],
    );
    if (!s) throw notFound('Поток не найден');
    const today = todayIn(s.timezone);
    const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
    const members = (await streamMembers(id)).filter((m) => m.status === 'approved');
    const stats = await memberStats(db, members, s);
    const all = [...stats.values()];
    const counts: Record<MemberLabel, number> = { on_plan: 0, behind: 0, no_reports: 0, new: 0 };
    for (const st of all) counts[st.label]++;
    const avg = (xs: (number | null)[]) => {
      const v = xs.filter((x): x is number => x !== null);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const ids = members.map((m) => m.id);
    const write = (await attentionForStream(db, s, stats)).filter((i) => !i.contactedAt && i.reasons[0].level !== 'praise');
    const [pending] = await db.query<{ n: number }>(`select count(*)::int as n from memberships where stream_id = $1 and status = 'pending'`, [id]);
    const [awaiting] = await db.query<{ n: number }>(
      `select count(*)::int as n from statements where membership_id = any($1) and date = $2 and reaction is null and reply is null`,
      [ids, today],
    );
    const [meas] = await db.query<{ id: string; name: string; deadline: string }>(
      `select id, name, deadline::text as deadline from measurements
       where stream_id = $1 and closed_at is null and opens_on <= $2 order by deadline desc limit 1`,
      [id, today],
    );
    const [submitted] = meas
      ? await db.query<{ n: number }>('select count(distinct membership_id)::int as n from measurement_results where measurement_id = $1 and membership_id = any($2)', [meas.id, ids])
      : [{ n: 0 }];
    const [blog] = await db.query<{ n: number; authors: number }>(
      `select count(*)::int as n, count(distinct g.user_id)::int as authors from ig_media g join memberships m on m.user_id = g.user_id
       where m.id = any($1) and g.published_at >= now() - interval '7 days'`,
      [ids],
    );
    const [event] = await db.query<{ title: string; start_date: string; end_date: string; time: string }>(
      `select title, start_date::text as start_date, end_date::text as end_date, time from calendar_events
       where stream_id = $1 and end_date >= $2 order by start_date, time limit 1`,
      [id, today],
    );
    const [goals] = await db.query<{ n: number }>('select count(*)::int as n from stream_goals where stream_id = $1 and enabled', [id]);
    return {
      ...streamView(s),
      myRole,
      day: Math.min(s.duration_days, Math.max(1, days(today, s.start_date) + 1)),
      members: members.length,
      pending: pending.n,
      counts,
      taskRate: avg(all.map((x) => x.taskRate)),
      avgSteps: avg(all.map((x) => x.avgSteps)),
      statementsToday: all.filter((x) => x.today.statement).length,
      awaitingReply: awaiting.n,
      write: { count: write.length, names: write.slice(0, 3).map((i) => i.name.split(/\s+/)[0]) },
      measurement: meas ? { name: meas.name, deadline: meas.deadline, missing: Math.max(0, members.length - submitted.n) } : null,
      blogWeek: { posts: blog.n, authors: blog.authors },
      nextEvent: event ? { title: event.title, startDate: event.start_date, endDate: event.end_date, time: event.time, today: event.start_date <= today } : null,
      makeoverDay: s.makeover_start && s.makeover_start <= today ? days(today, s.makeover_start) + 1 : null,
      makeoverStart: s.makeover_start,
      goals: goals.n,
    };
  });

  app.get('/mod/streams/:id', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const myRole = await streamRole(db, req.userId, id);
    const [s] = await db.query<StreamRow & { require_approval: boolean }>(`${STREAM_SELECT} where s.id = $1`, [id]);
    return { ...streamView(s), requireApproval: s.require_approval, myRole };
  });

  /** Помощник: кому написать сегодня — по всем видимым потокам или по одному. */
  app.get('/mod/attention', async (req) => {
    await requireModerator(db, req.userId);
    const { streamId } = parse(z.object({ streamId: zId.optional() }), req.query);
    if (streamId) await requireStreamAccess(db, req.userId, streamId);
    const streams = await db.query<StreamRow>(
      `${STREAM_SELECT} where ${visibleStream('$1')} and ($2::uuid is null or s.id = $2) order by s.created_at desc`,
      [req.userId, streamId ?? null],
    );
    return attentionList(db, streams);
  });

  /** Утренняя сводка: включить/выключить и время (по Казахстану). */
  app.patch('/mod/digest', async (req) => {
    await requireModerator(db, req.userId);
    const b = parse(z.object({ enabled: z.boolean().optional(), time: z.string().regex(HHMM, 'время ЧЧ:ММ').optional() }), req.body);
    const [r] = await db.query<{ digest_enabled: boolean; digest_time: string }>(
      'update users set digest_enabled = coalesce($2, digest_enabled), digest_time = coalesce($3, digest_time) where id = $1 returning digest_enabled, digest_time',
      [req.userId, b.enabled ?? null, b.time ?? null],
    );
    return { enabled: r.digest_enabled, time: r.digest_time };
  });

  /** Сводка по всем видимым потокам: участники, заявки, кому написать, выполнение, анализы, команда. */
  app.get('/mod/summary', async (req) => {
    await requireModerator(db, req.userId);
    const streams = await db.query<StreamRow & { my_role: string }>(
      `${STREAM_SELECT.replace('from streams s', `, ${myRoleSql('$1')} as my_role from streams s`)} where ${visibleStream('$1')} order by s.created_at desc`,
      [req.userId],
    );
    const out = [];
    for (const s of streams) {
      const today = todayIn(s.timezone);
      const members = (await streamMembers(s.id)).filter((m) => m.status === 'approved');
      const stats = await memberStats(db, members, s);
      const rates = [...stats.values()].map((x) => x.taskRate).filter((x): x is number => x !== null);
      const statements = [...stats.values()].filter((x) => x.today.statement).length;
      const items = (await attentionForStream(db, s, stats)).filter((i) => !i.contactedAt);
      const [pending] = await db.query<{ n: number }>(`select count(*)::int as n from memberships where stream_id = $1 and status = 'pending'`, [s.id]);
      const [meas] = await db.query<{ id: string; name: string; deadline: string }>(
        `select id, name, deadline::text as deadline from measurements
         where stream_id = $1 and closed_at is null and opens_on <= $2 order by deadline desc limit 1`,
        [s.id, today],
      );
      const [submitted] = meas
        ? await db.query<{ n: number }>(
            `select count(*)::int as n from measurement_results r join memberships m on m.id = r.membership_id
             where r.measurement_id = $1 and m.status = 'approved'`,
            [meas.id],
          )
        : [{ n: 0 }];
      const [team] = await db.query<{ n: number; last: Date | null }>(
        `select (select count(*)::int from stream_moderators where stream_id = $1) as n,
                greatest(
                  (select max(created_at) from broadcasts where stream_id = $1),
                  (select max(t.created_at) from tasks t join memberships m on m.id = t.membership_id where m.stream_id = $1 and t.from_moderator),
                  (select max(m.decided_at) from memberships m where m.stream_id = $1),
                  (select max(c.contacted_at) from attention_contacts c join memberships m on m.id = c.membership_id where m.stream_id = $1),
                  (select max(a.created_at) from access_log a join memberships m on m.id = a.membership_id where m.stream_id = $1)
                ) as last`,
        [s.id],
      );
      out.push({
        id: s.id,
        name: s.name,
        myRole: s.my_role,
        day: Math.max(0, Math.round((Date.parse(today) - Date.parse(s.start_date)) / 86400000) + 1),
        durationDays: s.duration_days,
        members: members.length,
        pending: pending.n,
        write: items.filter((i) => i.reasons[0].level !== 'praise').length,
        praise: items.filter((i) => i.reasons[0].level === 'praise').length,
        taskRate: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null,
        statementsToday: statements,
        measurement: meas ? { name: meas.name, deadline: meas.deadline, submitted: submitted.n } : null,
        team: team.n,
        lastTeamActivity: team.last,
      });
    }
    return out;
  });

  /** Отметка «связались»: участник уходит из списка на два дня, команда видит, кто написал. */
  app.post('/mod/members/:id/contacted', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    await memberAccess(req.userId, id);
    await db.query('insert into attention_contacts (membership_id, moderator_id) values ($1, $2)', [id, req.userId]);
    return { ok: true };
  });

  /** Рейтинг шагов потока для команды (скрытые участники видны с пометкой — команда видит всех). */
  app.get('/mod/streams/:id/rating', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const { week } = parse(z.object({ week: z.enum(['current', 'previous']).default('current') }), req.query);
    await requireStreamAccess(db, req.userId, id);
    const [s] = await db.query<StreamRow>(`${STREAM_SELECT} where s.id = $1`, [id]);
    return streamRating(db, s, week);
  });

  app.get('/mod/streams/:id/members', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireStreamAccess(db, req.userId, id);
    const [s] = await db.query<StreamRow>(`${STREAM_SELECT} where s.id = $1`, [id]);
    const members = await streamMembers(id);
    const stats = await memberStats(db, members, s);
    return members.map((m) => {
      const st = stats.get(m.id)!;
      return {
        id: m.id,
        name: displayName(m),
        avatarUrl: avatarUrl(m.avatar_path),
        blocked: m.status === 'blocked',
        label: st.label,
        today: st.today,
        taskRate: st.taskRate,
        lastActivity: st.lastActivity,
        stepsBelow: st.stepsBelow,
      };
    });
  });

  async function memberAccess(userId: string, membershipId: string) {
    const [m] = await db.query<{ id: string; stream_id: string; status: string; decided_at: Date | null; requested_at: Date; user_id: string }>(
      'select id, stream_id, status, decided_at, requested_at, user_id from memberships where id = $1',
      [membershipId],
    );
    if (!m) throw notFound('Участник не найден');
    await requireStreamAccess(db, userId, m.stream_id);
    const [s] = await db.query<StreamRow>(`${STREAM_SELECT} where s.id = $1`, [m.stream_id]);
    return { m, s };
  }

  app.get('/mod/members/:id', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const { m, s } = await memberAccess(req.userId, id);
    // досье содержит шаги и физнормативы — данные о здоровье
    await logAccess(db, req.userId, m.id, 'dossier');
    const [u] = await db.query<{ name: string; phone: string | null; email: string | null; about: string; contract: string; avatar_path: string | null }>(
      'select name, coalesce(contact_phone, phone) as phone, email, about, contract, avatar_path from users where id = $1',
      [m.user_id],
    );
    const st = (await memberStats(db, [m], s)).get(m.id)!;
    const goals = await db.query<{ id: string; title: string; color: string; result: string; criteria: { done: boolean }[]; custom: boolean }>(
      `select g.id, coalesce(sg.title, g.title) as title, coalesce(sg.color, g.color) as color, g.result, g.criteria, g.custom
       from goals g left join stream_goals sg on sg.id = g.stream_goal_id
       where g.membership_id = $1 and (sg.id is null or sg.enabled) order by coalesce(sg.position, g.position), title`,
      [m.id],
    );
    const interim = await db.query<{ id: string; goal_id: string; horizon: string; text: string; target: unknown; unit: string | null; progress: unknown }>(
      'select id, goal_id, horizon, text, target, unit, progress from interim_goals where membership_id = $1 order by start_date',
      [m.id],
    );
    return {
      member: {
        id: m.id,
        name: displayName(u),
        contact: u.phone ?? u.email,
        avatarUrl: avatarUrl(u.avatar_path),
        about: u.about,
        contract: u.contract,
        blocked: m.status === 'blocked',
        status: m.status,
      },
      stream: { id: s.id, name: s.name, stepsThreshold: s.steps_threshold, durationDays: s.duration_days, modules: s.modules, horizons: s.horizons },
      stats: { ...st, days: undefined },
      days: st.days,
      goals: goals.map((g) => ({
        id: g.id,
        title: g.title,
        color: g.color,
        result: g.result,
        custom: g.custom,
        progress: g.criteria.length ? g.criteria.filter((c) => c.done).length / g.criteria.length : 0,
      })),
      interim: interim.map((i) => ({
        id: i.id,
        goalId: i.goal_id,
        horizon: i.horizon,
        text: i.text,
        target: i.target === null ? null : Number(i.target),
        unit: i.unit,
        progress: Number(i.progress),
      })),
    };
  });

  app.get('/mod/members/:id/statements/:date/audio-link', async (req) => {
    await requireModerator(db, req.userId);
    const p = parse(z.object({ id: zId, date: zDate }), req.params);
    const { m } = await memberAccess(req.userId, p.id);
    const [s] = await db.query<{ audio_path: string | null }>('select audio_path from statements where membership_id = $1 and date = $2', [m.id, p.date]);
    if (!s?.audio_path) throw notFound('Записи нет');
    await logAccess(db, req.userId, m.id, 'audio');
    return { url: `/v1/audio/${await auth.audioToken(m.id, p.date)}` };
  });

  app.get('/mod/members/:id/statements/:date/audio', async (req, reply) => {
    await requireModerator(db, req.userId);
    const p = parse(z.object({ id: zId, date: zDate }), req.params);
    const { m } = await memberAccess(req.userId, p.id);
    const [s] = await db.query<{ audio_path: string | null }>('select audio_path from statements where membership_id = $1 and date = $2', [m.id, p.date]);
    if (!s?.audio_path || !(await files.exists(s.audio_path))) throw notFound('Записи нет');
    const f = files.open(s.audio_path);
    return reply.header('Content-Type', f.type).header('Cache-Control', 'private, no-store').send(f.stream);
  });

  /** Реакция и/или короткий ответ команды на заявление. Пустые значения убирают обратную связь. */
  app.put('/mod/members/:id/statements/:date/feedback', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    await requireModerator(db, req.userId);
    const p = parse(z.object({ id: zId, date: zDate }), req.params);
    const b = parse(z.object({ reaction: z.enum(REACTIONS).nullable(), reply: zText(300).nullable() }), req.body);
    const { m } = await memberAccess(req.userId, p.id);
    const reply = b.reply?.trim() || null;
    const [before] = await db.query<{ reaction: string | null; reply: string | null }>(
      'select reaction, reply from statements where membership_id = $1 and date = $2',
      [m.id, p.date],
    );
    if (!before) throw notFound('Заявления за этот день нет');
    const empty = !b.reaction && !reply;
    await db.query(
      `update statements set reaction = $3, reply = $4, reply_by = $5, replied_at = $6 where membership_id = $1 and date = $2`,
      [m.id, p.date, b.reaction, reply, empty ? null : req.userId, empty ? null : new Date()],
    );
    const changed = (b.reaction && b.reaction !== before.reaction) || (reply && reply !== before.reply);
    if (changed && m.status === 'approved') {
      // Текст ответа в пуш не кладём: заявление может касаться здоровья
      await push.notifyUser(m.user_id, 'Команда ответила на заявление', reply ? 'Откройте приложение, чтобы прочитать' : `Реакция ${b.reaction}`, {
        type: 'statement_feedback',
        date: p.date,
      });
    }
    const [row] = await db.query<FeedbackRow>(
      `select ${FEEDBACK_COLS} from statements s left join users ru on ru.id = s.reply_by where s.membership_id = $1 and s.date = $2`,
      [m.id, p.date],
    );
    return { feedback: feedbackView(row) };
  });

  app.post('/mod/members/:id/tasks', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(
      z.object({
        id: zId,
        goalId: zId,
        text: zText(300).min(1),
        date: zDate,
        comment: zText(500).optional(),
        notify: z.boolean().default(true),
      }),
      req.body,
    );
    const { m, s } = await memberAccess(req.userId, id);
    if (m.status !== 'approved') throw conflict('not_active', 'Участник сейчас не активен в потоке');
    const today = todayIn(s.timezone);
    if (b.date < today) throw badRequest('bad_date', 'Нельзя поставить задачу на прошедший день');
    const [g] = await db.query('select 1 from goals where id = $1 and membership_id = $2', [b.goalId, m.id]);
    if (!g) throw notFound('Цель не найдена');
    await db.query(
      `insert into tasks (id, membership_id, goal_id, text, date, from_moderator, comment)
       values ($1, $2, $3, $4, $5, true, $6) on conflict (id) do nothing`,
      [b.id, m.id, b.goalId, b.text, b.date, b.comment || null],
    );
    if (b.notify) {
      // Текст задачи в уведомление не кладём: пуш идёт через внешние сервисы, а задача может касаться здоровья
      await push.notifyUser(m.user_id, 'Модератор добавил задачу', 'Откройте приложение, чтобы посмотреть', { type: 'task', taskId: b.id });
    }
    return { ok: true };
  });

  app.get('/mod/streams/:id/broadcasts', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireStreamAccess(db, req.userId, id);
    return db.query(
      'select id, text, recipients, created_at as "createdAt" from broadcasts where stream_id = $1 order by created_at desc limit 50',
      [id],
    );
  });

  app.post('/mod/streams/:id/broadcasts', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(z.object({ text: zText(1000).min(1) }), req.body);
    await requireStreamAccess(db, req.userId, id);
    const [s] = await db.query<{ name: string }>('select name from streams where id = $1', [id]);
    const users = await db.query<{ user_id: string }>(`select user_id from memberships where stream_id = $1 and status = 'approved'`, [id]);
    await db.query('insert into broadcasts (stream_id, author_id, text, recipients) values ($1, $2, $3, $4)', [id, req.userId, b.text, users.length]);
    for (const u of users) await push.notifyUser(u.user_id, s.name, b.text, { type: 'broadcast' });
    return { ok: true, recipients: users.length };
  });

  app.patch('/mod/streams/:id', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(
      z.object({
        name: zText(80).min(1).optional(),
        requireApproval: z.boolean().optional(),
        stepsThreshold: z.number().int().min(0).max(100_000).optional(),
        modules: z.object({ statements: z.boolean(), steps: z.boolean(), analyses: z.boolean(), goals: z.boolean(), ai: z.boolean(), rating: z.boolean(), blog: z.boolean() }).partial().optional(),
        targetIndex: z.number().int().min(10).max(100).optional(),
        allowCustomGoals: z.boolean().optional(),
        reminders: z
          .object({ enabled: z.boolean(), morning: z.string().regex(HHMM, 'время ЧЧ:ММ'), evening: z.string().regex(HHMM, 'время ЧЧ:ММ') })
          .partial()
          .optional(),
      }),
      req.body,
    );
    const myRole = await requireOwner(db, req.userId, id);
    if (b.modules || b.stepsThreshold !== undefined || b.targetIndex !== undefined || b.allowCustomGoals !== undefined) await requireProgramEditor(db, req.userId, id);
    await db.query(
      `update streams set
         name = coalesce($2, name),
         require_approval = coalesce($3, require_approval),
         steps_threshold = coalesce($4, steps_threshold),
         modules = modules || coalesce($5::jsonb, '{}'::jsonb),
         reminders = reminders || coalesce($6::jsonb, '{}'::jsonb),
         target_index = coalesce($7, target_index),
         allow_custom_goals = coalesce($8, allow_custom_goals)
       where id = $1`,
      [
        id,
        b.name ?? null,
        b.requireApproval ?? null,
        b.stepsThreshold ?? null,
        b.modules ? JSON.stringify(b.modules) : null,
        b.reminders ? JSON.stringify(b.reminders) : null,
        b.targetIndex ?? null,
        b.allowCustomGoals ?? null,
      ],
    );
    const [s] = await db.query<StreamRow & { require_approval: boolean }>(`${STREAM_SELECT} where s.id = $1`, [id]);
    return { ...streamView(s), requireApproval: s.require_approval, myRole };
  });

  app.post('/mod/streams/:id/new-code', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    await requireOwner(db, req.userId, id);
    for (let i = 0; i < 5; i++) {
      try {
        const [r] = await db.query<{ code: string }>('update streams set code = $2 where id = $1 returning code', [id, newStreamCode()]);
        return { code: r.code };
      } catch (e) {
        if (!String((e as Error).message).includes('streams_code_key')) throw e;
      }
    }
    throw new Error('Не удалось создать новый код');
  });

  /* ---------- Физнормативы потока ---------- */

  app.put('/mod/streams/:id/norms', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(
      z.object({
        norms: z
          .array(
            z.object({
              id: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
              name: zText(40).min(1),
              unit: zText(12).default(''),
              norm: z.number().positive().max(100_000),
            }),
          )
          .max(8, 'Не больше 8 нормативов'),
      }),
      req.body,
    );
    const role = await requireProgramEditor(db, req.userId, id);
    // Модератор добавляет и меняет нормативы, но не удаляет: все прежние должны остаться в списке
    if (RANK[role] < RANK.coordinator) {
      const [cur] = await db.query<{ norms: { id: string }[] | null }>('select norms from streams where id = $1', [id]);
      const kept = new Set(b.norms.map((n) => n.id).filter(Boolean));
      if ((cur?.norms ?? []).some((n) => !kept.has(n.id))) throw forbidden('Удалить норматив может тренер или координатор');
    }
    if (b.norms.some((n) => /^шаг/i.test(n.name.trim()))) throw badRequest('steps_norm', 'Шаги уже есть в нормативах первой строкой — это порог шагов в день');
    // У старых нормативов сохраняем id — к нему привязаны уже внесённые результаты
    const seen = new Set<string>();
    const norms = b.norms.map((n) => {
      let nid = n.id ?? `n_${randomBytes(4).toString('hex')}`;
      if (seen.has(nid)) nid = `n_${randomBytes(4).toString('hex')}`;
      seen.add(nid);
      return { id: nid, name: n.name.trim(), unit: n.unit.trim(), norm: n.norm };
    });
    await db.query('update streams set norms = $2::jsonb where id = $1', [id, JSON.stringify(norms)]);
    return { norms };
  });

  /* ---------- Команда модераторов ---------- */

  /** Роль человека в команде потока: платформенная роль важнее роли в потоке. */
  async function memberRole(streamId: string, userId: string): Promise<StreamRole | null> {
    const [r] = await db.query<{ role: StreamRole }>(
      `select coalesce(u.platform_role, sm.role) as role from stream_moderators sm join users u on u.id = sm.user_id
       where sm.stream_id = $1 and sm.user_id = $2`,
      [streamId, userId],
    );
    return r?.role ?? null;
  }

  async function team(streamId: string, me: string) {
    const rows = await db.query<{ user_id: string; role: StreamRole; name: string; phone: string | null; email: string | null; avatar_path: string | null; added_at: Date }>(
      `select sm.user_id, coalesce(u.platform_role, sm.role) as role, u.name, coalesce(u.contact_phone, u.phone) as phone, u.email, u.avatar_path, sm.added_at
       from stream_moderators sm join users u on u.id = sm.user_id
       where sm.stream_id = $1`,
      [streamId],
    );
    rows.sort((a, b) => RANK[b.role] - RANK[a.role] || a.added_at.getTime() - b.added_at.getTime());
    return rows.map((r) => ({
      userId: r.user_id,
      role: r.role,
      name: r.name || r.phone || r.email || 'Модератор',
      contact: r.phone ?? r.email,
      avatarUrl: avatarUrl(r.avatar_path),
      addedAt: r.added_at,
      isMe: r.user_id === me,
    }));
  }

  app.get('/mod/streams/:id/team', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const myRole = await streamRole(db, req.userId, id);
    return { myRole, members: await team(id, req.userId) };
  });

  /** Добавить модератора: по имени (вход по личному коду) или по телефону/почте существующего человека. */
  app.post('/mod/streams/:id/team', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const b = parse(
      z.object({ name: zText(80).optional(), contact: zText(254).optional(), role: z.enum(['coordinator', 'moderator']).default('moderator') }),
      req.body,
    );
    if (!b.contact?.trim() && !b.name?.trim()) throw badRequest('no_name', 'Укажите имя');
    const myRole = await streamRole(db, req.userId, id);
    if (!canAssign(myRole, b.role)) throw forbidden('Координатора назначают владелец и тренеры');
    const added = await db.tx(async (q) => {
      let userId: string;
      let loginCode: string | null = null;
      if (b.contact?.trim()) {
        userId = await findOrCreateUser(q, b.contact);
        const [already] = await q.query('select 1 from stream_moderators where stream_id = $1 and user_id = $2', [id, userId]);
        if (already) throw conflict('already_in_team', 'Этот человек уже в команде потока');
        const [member] = await q.query(`select 1 from memberships where user_id = $1 and status in ('pending', 'approved', 'blocked')`, [userId]);
        if (member) throw conflict('is_participant', 'Этот человек сейчас участник потока. Модератором он сможет стать, когда выйдет из потока');
        await q.query(`update users set is_moderator = true, name = case when name = '' then coalesce($2, '') else name end where id = $1`, [userId, b.name?.trim() || null]);
        const [u] = await q.query<{ login_code_hash: string | null }>('select login_code_hash from users where id = $1', [userId]);
        if (!u.login_code_hash) loginCode = await auth.setLoginCode(q, userId);
      } else {
        ({ userId, loginCode } = await auth.createCodeUser(q, { name: b.name!.trim(), isModerator: true }));
      }
      await q.query(`insert into stream_moderators (stream_id, user_id, role, added_by) values ($1, $2, $3, $4)`, [id, userId, b.role, req.userId]);
      return { userId, loginCode };
    });
    const [s] = await db.query<{ name: string }>('select name from streams where id = $1', [id]);
    const label = b.role === 'coordinator' ? 'координатором' : 'модератором';
    await push.notifyUser(added.userId, 'Вы в команде потока', `Вас добавили ${label} потока «${s.name}»`, { type: 'team' });
    return { members: await team(id, req.userId), loginCode: added.loginCode };
  });

  /** Новый код входа модератору команды (потерял телефон, забыл код): старый и все входы перестают работать. */
  app.post('/mod/streams/:id/team/:userId/login-code', async (req) => {
    await requireModerator(db, req.userId);
    const p = parse(z.object({ id: zId, userId: zId }), req.params);
    const myRole = await streamRole(db, req.userId, p.id);
    if (p.userId === req.userId) throw badRequest('self', 'Свой код меняйте в «Настройки → Код входа»');
    const target = await memberRole(p.id, p.userId);
    if (!target) throw notFound('Модератора нет в команде');
    if (!canManage(myRole, target)) throw forbidden('Новый код можно выдать только тому, кто ниже вас по роли');
    return { loginCode: await db.tx((q) => auth.setLoginCode(q, p.userId, { revokeSessions: true })) };
  });

  /** Новый код входа участнику: потерял код или телефон. Старый код и вход на других телефонах перестают работать. */
  app.post('/mod/members/:id/login-code', async (req) => {
    await requireModerator(db, req.userId);
    const { id } = parse(z.object({ id: zId }), req.params);
    const { m } = await memberAccess(req.userId, id);
    return { loginCode: await db.tx((q) => auth.setLoginCode(q, m.user_id, { revokeSessions: true })) };
  });

  /** Владелец убирает модератора; модератор может выйти из команды сам. */
  app.delete('/mod/streams/:id/team/:userId', async (req) => {
    await requireModerator(db, req.userId);
    const p = parse(z.object({ id: zId, userId: zId }), req.params);
    const myRole = await streamRole(db, req.userId, p.id);
    const target = await memberRole(p.id, p.userId);
    if (!target) throw notFound('Модератора нет в команде');
    if (p.userId !== req.userId && !canManage(myRole, target)) throw forbidden('Убрать можно только того, кто ниже вас по роли');
    await db.query('delete from stream_moderators where stream_id = $1 and user_id = $2', [p.id, p.userId]);
    return { ok: true };
  });

  /* ---------- Тренеры платформы (назначает только владелец) ---------- */

  async function requirePlatformOwner(userId: string) {
    await requireModerator(db, userId);
    if ((await platformRole(db, userId)) !== 'owner') throw forbidden('Тренеров назначает только владелец');
  }

  async function trainers() {
    const rows = await db.query<{ id: string; name: string; phone: string | null; email: string | null; avatar_path: string | null; streams: number }>(
      `select u.id, u.name, coalesce(u.contact_phone, u.phone) as phone, u.email, u.avatar_path,
              (select count(*)::int from streams s where s.owner_id = u.id) as streams
       from users u where u.platform_role = 'trainer' order by u.name`,
    );
    return rows.map((r) => ({ userId: r.id, name: r.name || r.phone || r.email || 'Тренер', contact: r.phone ?? r.email, avatarUrl: avatarUrl(r.avatar_path), streams: r.streams }));
  }

  app.get('/mod/trainers', async (req) => {
    await requirePlatformOwner(req.userId);
    return { trainers: await trainers() };
  });

  /** Назначить тренера: новый человек по имени (вход по личному коду) или существующий по телефону/почте. */
  app.post('/mod/trainers', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    await requirePlatformOwner(req.userId);
    const b = parse(z.object({ name: zText(80).optional(), contact: zText(254).optional() }), req.body);
    if (!b.contact?.trim() && !b.name?.trim()) throw badRequest('no_name', 'Укажите имя тренера');
    const added = await db.tx(async (q) => {
      let userId: string;
      let loginCode: string | null = null;
      if (b.contact?.trim()) {
        userId = await findOrCreateUser(q, b.contact);
        const [u] = await q.query<{ platform_role: string | null; login_code_hash: string | null }>('select platform_role, login_code_hash from users where id = $1', [userId]);
        if (u.platform_role === 'owner') throw conflict('is_owner', 'Это владелец платформы');
        if (u.platform_role === 'trainer') throw conflict('already_trainer', 'Этот человек уже тренер');
        const [member] = await q.query(`select 1 from memberships where user_id = $1 and status in ('pending', 'approved', 'blocked')`, [userId]);
        if (member) throw conflict('is_participant', 'Этот человек сейчас участник потока. Тренером он сможет стать, когда выйдет из потока');
        if (!u.login_code_hash) loginCode = await auth.setLoginCode(q, userId);
      } else {
        ({ userId, loginCode } = await auth.createCodeUser(q, { name: b.name!.trim(), isModerator: true }));
      }
      await q.query(
        `update users set is_moderator = true, platform_role = 'trainer', name = case when name = '' then coalesce($2, '') else name end where id = $1`,
        [userId, b.name?.trim() || null],
      );
      return { userId, loginCode };
    });
    await push.notifyUser(added.userId, 'Вы тренер', 'Вам открыт доступ ко всем потокам «Кактуса»', { type: 'team' });
    return { trainers: await trainers(), loginCode: added.loginCode };
  });

  /** Вход для проверки Apple: поток «Проверка Apple», участник и координатор, новые коды обоим. Только владелец. */
  /* --- Проверка нагрузки: только владелец --- */
  const requireLoadTestOwner = async (userId: string) => {
    await requireModerator(db, userId);
    if ((await platformRole(db, userId)) !== 'owner') throw forbidden('Доступно только владельцу');
  };
  app.get('/mod/load-test', async (req) => {
    await requireLoadTestOwner(req.userId);
    return loadTestStatus(db);
  });
  app.post('/mod/load-test/start', { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (req) => {
    await requireLoadTestOwner(req.userId);
    const b = parse(z.object({ minutes: z.number().int().min(2).max(15).optional() }), req.body ?? {});
    const st = await loadTestStatus(db);
    if (['preparing', 'running', 'cleaning'].includes(st.status)) throw conflict('load_test_running', 'Проверка уже идёт');
    try {
      await startLoadTest(db, cfg, files, req.userId, { ...DEFAULT_PARAMS, minutes: b.minutes ?? DEFAULT_PARAMS.minutes });
    } catch {
      throw conflict('load_test_running', 'Проверка уже идёт');
    }
    return loadTestStatus(db);
  });
  app.post('/mod/load-test/stop', async (req) => {
    await requireLoadTestOwner(req.userId);
    await stopLoadTest();
    return loadTestStatus(db);
  });

  app.post('/mod/app-review', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    await requireModerator(db, req.userId);
    if ((await platformRole(db, req.userId)) !== 'owner') throw forbidden('Доступно только владельцу');
    const b = parse(z.object({ consentVersion: zText(40).min(1) }), req.body);
    return db.tx((q) => prepareAppReview(q, auth, req.userId, b.consentVersion));
  });

  /** Новый код входа тренеру. */
  app.post('/mod/trainers/:userId/login-code', async (req) => {
    await requirePlatformOwner(req.userId);
    const { userId } = parse(z.object({ userId: zId }), req.params);
    if ((await platformRole(db, userId)) !== 'trainer') throw notFound('Тренер не найден');
    return { loginCode: await db.tx((q) => auth.setLoginCode(q, userId, { revokeSessions: true })) };
  });

  /** Снять роль тренера. Потоки, которые он создал, остаются; в них он остаётся координатором. */
  app.delete('/mod/trainers/:userId', async (req) => {
    await requirePlatformOwner(req.userId);
    const { userId } = parse(z.object({ userId: zId }), req.params);
    const [r] = await db.query(`update users set platform_role = null where id = $1 and platform_role = 'trainer' returning id`, [userId]);
    if (!r) throw notFound('Тренер не найден');
    return { trainers: await trainers() };
  });
}
