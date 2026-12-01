/**
 * Выгрузка потока в Excel для модератора: участники, задачи, шаги, заявления, анализы, индекс здоровья.
 * В файле — сведения о здоровье: каждая выгрузка записывается в журнал доступа каждого участника.
 */
import ExcelJS from 'exceljs';

import { buildAnalyses, preloadAnalyses } from './analyses/service.js';
import type { Sex } from './analyses/catalog.js';
import type { Queryable } from './db/index.js';
import { stepsSourceLabel } from './steps-source.js';
import { STREAM_SELECT, type StreamRow } from './streams.js';

const HEADER_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F5EC' } };

function sheet(wb: ExcelJS.Workbook, name: string, columns: { header: string; key: string; width: number }[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns;
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.fill = HEADER_FILL;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return ws;
}

const STATUS: Record<string, string> = { normal: 'норма', border: 'у границы', low: 'ниже нормы', high: 'выше нормы', unknown: 'оценивает модератор' };
const MEMBER: Record<string, string> = { approved: 'в потоке', blocked: 'заблокирован' };

export async function buildStreamWorkbook(q: Queryable, streamId: string): Promise<{ buffer: Buffer; fileName: string; membershipIds: string[] }> {
  const [s] = await q.query<StreamRow>(`${STREAM_SELECT} where s.id = $1`, [streamId]);
  const members = await q.query<{ id: string; status: string; decided_at: Date | null; requested_at: Date; name: string; phone: string | null; sex: Sex | null }>(
    `select m.id, m.status, m.decided_at, m.requested_at, u.name, coalesce(u.contact_phone, u.phone) as phone, u.sex
     from memberships m join users u on u.id = m.user_id
     where m.stream_id = $1 and m.status in ('approved', 'blocked') order by u.name`,
    [streamId],
  );
  const ids = members.map((m) => m.id);
  const nameOf = new Map(members.map((m) => [m.id, m.name || 'Участник']));
  // Анализы и статистика — одним набором запросов на весь поток
  const batch = await preloadAnalyses(q, members, s);
  const stats = batch.stats;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Кактус';
  wb.created = new Date();

  // Индекс и анализы считаем один раз на участника
  const analyses = new Map<string, Awaited<ReturnType<typeof buildAnalyses>>>();
  for (const m of members) analyses.set(m.id, await buildAnalyses(q, m, s, m.sex, batch));
  const lastIndex = (id: string) => [...(analyses.get(id)?.measurements ?? [])].reverse().find((x) => x.index)?.index?.total ?? null;

  /* Участники */
  const wsM = sheet(wb, 'Участники', [
    { header: 'Участник', key: 'name', width: 26 },
    { header: 'Телефон', key: 'phone', width: 16 },
    { header: 'Статус', key: 'status', width: 14 },
    { header: 'В потоке с', key: 'since', width: 12 },
    { header: 'Выполнение задач, %', key: 'rate', width: 12 },
    { header: 'Шаги в среднем', key: 'steps', width: 12 },
    { header: 'Заявлений', key: 'statements', width: 11 },
    { header: 'Дней ниже порога шагов', key: 'below', width: 12 },
    { header: 'Индекс здоровья, %', key: 'index', width: 12 },
  ]);
  for (const m of members) {
    const st = stats.get(m.id)!;
    wsM.addRow({
      name: nameOf.get(m.id),
      phone: m.phone ?? '',
      status: MEMBER[m.status] ?? m.status,
      since: m.decided_at ?? m.requested_at,
      rate: st.taskRate === null ? null : Math.round(st.taskRate * 100),
      steps: st.avgSteps,
      statements: `${st.statementsSent} из ${st.statementDays}`,
      below: st.stepsBelow,
      index: lastIndex(m.id),
    });
  }
  wsM.getColumn('since').numFmt = 'dd.mm.yyyy';

  if (!ids.length) {
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return { buffer, fileName: fileName(s.name), membershipIds: ids };
  }

  /* Задачи */
  const wsT = sheet(wb, 'Задачи', [
    { header: 'Участник', key: 'name', width: 24 },
    { header: 'Цель', key: 'goal', width: 16 },
    { header: 'Задача', key: 'text', width: 40 },
    { header: 'Дата', key: 'date', width: 12 },
    { header: 'Повтор', key: 'repeat', width: 12 },
    { header: 'Выполнено дней', key: 'done', width: 12 },
    { header: 'От модератора', key: 'mod', width: 12 },
  ]);
  const tasks = await q.query<{ membership_id: string; goal: string; text: string; date: string; repeat_daily: boolean; from_moderator: boolean; done: number }>(
    `select t.membership_id, coalesce(sg.title, g.title) as goal, t.text, t.date::text as date, t.repeat_daily, t.from_moderator,
            (select count(*)::int from task_completions c where c.task_id = t.id and c.done) as done
     from tasks t join goals g on g.id = t.goal_id left join stream_goals sg on sg.id = g.stream_goal_id
     where t.membership_id = any($1::uuid[]) order by t.membership_id, t.date`,
    [ids],
  );
  for (const t of tasks)
    wsT.addRow({ name: nameOf.get(t.membership_id), goal: t.goal, text: t.text, date: t.date, repeat: t.repeat_daily ? 'ежедневно' : 'разовая', done: t.done, mod: t.from_moderator ? 'да' : '' });

  /* Шаги */
  const wsS = sheet(wb, 'Шаги', [
    { header: 'Участник', key: 'name', width: 24 },
    { header: 'Дата', key: 'date', width: 12 },
    { header: 'Шаги', key: 'count', width: 10 },
    { header: 'Ниже порога', key: 'below', width: 12 },
    { header: 'Источник', key: 'source', width: 18 },
  ]);
  const steps = await q.query<{ membership_id: string; date: string; count: number; source: string; origin: string | null }>(
    'select membership_id, date::text as date, count, source, origin from steps where membership_id = any($1::uuid[]) order by membership_id, date',
    [ids],
  );
  for (const r of steps)
    wsS.addRow({ name: nameOf.get(r.membership_id), date: r.date, count: r.count, below: r.count < s.steps_threshold ? 'да' : '', source: stepsSourceLabel(r.source, r.origin) });

  /* Физнормативы */
  const norms = (s.norms as { id: string; name: string; unit: string; norm: number }[]) ?? [];
  const wsF = sheet(wb, 'Физнормативы', [
    { header: 'Участник', key: 'name', width: 24 },
    { header: 'Дата', key: 'date', width: 12 },
    { header: 'Норматив', key: 'norm', width: 18 },
    { header: 'Результат', key: 'value', width: 10 },
    { header: 'Норма', key: 'target', width: 12 },
  ]);
  const fitness = await q.query<{ membership_id: string; date: string; norm_id: string; value: unknown }>(
    'select membership_id, date::text as date, norm_id, value from fitness where membership_id = any($1::uuid[]) order by membership_id, date',
    [ids],
  );
  for (const f of fitness) {
    const n = norms.find((x) => x.id === f.norm_id);
    wsF.addRow({ name: nameOf.get(f.membership_id), date: f.date, norm: n?.name ?? f.norm_id, value: Number(f.value), target: n ? `${n.norm} ${n.unit}` : '' });
  }

  /* Заявления */
  const wsZ = sheet(wb, 'Заявления', [
    { header: 'Участник', key: 'name', width: 24 },
    { header: 'Дата', key: 'date', width: 12 },
    { header: 'Заявление', key: 'text', width: 70 },
  ]);
  const st = await q.query<{ membership_id: string; date: string; text: string; kind: string; duration_sec: number | null }>(
    'select membership_id, date::text as date, text, kind, duration_sec from statements where membership_id = any($1::uuid[]) order by membership_id, date',
    [ids],
  );
  for (const r of st) {
    const text = r.kind === 'voice' && !r.text ? `голосовое, ${Math.max(1, Math.round((r.duration_sec ?? 0) / 60))} мин (слушать в приложении)` : r.text;
    wsZ.addRow({ name: nameOf.get(r.membership_id), date: r.date, text });
  }
  wsZ.getColumn('text').alignment = { wrapText: true, vertical: 'top' };

  /* Анализы */
  const wsA = sheet(wb, 'Анализы', [
    { header: 'Участник', key: 'name', width: 24 },
    { header: 'Замер', key: 'measurement', width: 16 },
    { header: 'Показатель', key: 'indicator', width: 36 },
    { header: 'Значение', key: 'value', width: 10 },
    { header: 'Ед.', key: 'unit', width: 10 },
    { header: 'Норма', key: 'norm', width: 16 },
    { header: 'Статус', key: 'status', width: 18 },
  ]);
  /* Индекс здоровья */
  const a0 = analyses.get(ids[0])!;
  const wsI = sheet(wb, 'Индекс здоровья', [
    { header: 'Участник', key: 'name', width: 24 },
    ...a0.measurements.map((m) => ({ header: m.name, key: m.id, width: 14 })),
  ]);
  for (const m of members) {
    const a = analyses.get(m.id)!;
    const row: Record<string, unknown> = { name: nameOf.get(m.id) };
    for (const ms of a.measurements) {
      row[ms.id] = ms.index?.total ?? (ms.submittedAt ? null : 'не сдал');
      for (const c of a.catalog) {
        const v = ms.values[c.id];
        if (!v) continue;
        wsA.addRow({
          name: nameOf.get(m.id),
          measurement: ms.name,
          indicator: c.name,
          value: v.comparator === '=' ? v.value : `${v.comparator}${v.value}`,
          unit: c.unit,
          norm: c.normLabel,
          status: STATUS[v.status] ?? v.status,
        });
      }
    }
    wsI.addRow(row);
  }

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return { buffer, fileName: fileName(s.name), membershipIds: ids };
}

function fileName(stream: string) {
  const d = new Date().toISOString().slice(0, 10);
  return `Кактус — ${stream.replace(/[\\/:*?"<>|«»]/g, '').trim()} — ${d}.xlsx`;
}
