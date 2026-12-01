/** Сводка анализов участника: замеры, значения, статусы, индекс здоровья. */
import type { Queryable } from '../db/index.js';
import { todayIn } from '../lib/time.js';
import { memberStats } from '../stats.js';
import type { StreamRow } from '../streams.js';
import { GROUPS, normFor, normLabel, type Range, scoreOf, type Sex, statusOf, type Status, streamCatalog } from './catalog.js';

/** Веса блоков индекса здоровья (макет «Панель анализов»). */
export const WEIGHTS = { analyses: 0.6, fitness: 0.25, regularity: 0.15 };

type MeasurementRow = { id: string; name: string; opens_on: string; deadline: string; closed_at: Date | null };
type ValueRow = { measurement_id: string; indicator_id: string; value: unknown; comparator: string };
type BlankRow = { id: string; measurement_id: string; file_name: string; mime: string; size: number; created_at: Date };
type Member = { id: string; decided_at: Date | null; requested_at: Date };

/** Данные анализов сразу для многих участников потока — для таблицы индекса и выгрузки (вместо запросов на каждого). */
export type AnalysesBatch = Awaited<ReturnType<typeof preloadAnalyses>>;

export async function preloadAnalyses(q: Queryable, members: Member[], stream: StreamRow) {
  const ids = members.map((m) => m.id);
  const by = <T extends { membership_id: string }>(rows: T[]) => {
    const g = new Map<string, T[]>();
    for (const r of rows) (g.get(r.membership_id) ?? g.set(r.membership_id, []).get(r.membership_id)!).push(r);
    return g;
  };
  const measurements = await q.query<MeasurementRow>(
    `select id, name, opens_on::text as opens_on, deadline::text as deadline, closed_at
     from measurements where stream_id = $1 order by opens_on, created_at`,
    [stream.id],
  );
  const results = by(await q.query<{ membership_id: string; measurement_id: string; submitted_at: Date }>('select membership_id, measurement_id, submitted_at from measurement_results where membership_id = any($1)', [ids]));
  const values = by(await q.query<ValueRow & { membership_id: string }>('select membership_id, measurement_id, indicator_id, value, comparator from analysis_values where membership_id = any($1)', [ids]));
  const blanks = by(
    await q.query<BlankRow & { membership_id: string }>('select membership_id, id, measurement_id, file_name, mime, size, created_at from blanks where membership_id = any($1) order by created_at', [ids]),
  );
  const lastFitness = by(
    await q.query<{ membership_id: string; norm_id: string; value: unknown }>(
      'select distinct on (membership_id, norm_id) membership_id, norm_id, value from fitness where membership_id = any($1) order by membership_id, norm_id, date desc',
      [ids],
    ),
  );
  const stats = await memberStats(q, members, stream);
  return { measurements, results, values, blanks, lastFitness, stats };
}

export async function buildAnalyses(q: Queryable, membership: Member, stream: StreamRow & { target_index?: number }, sex: Sex | null, batch?: AnalysesBatch) {
  batch ??= await preloadAnalyses(q, [membership], stream);
  const today = todayIn(stream.timezone);
  const catalog = streamCatalog(stream.indicator_norms).map((i) => {
    const norm = normFor(i, sex);
    return { id: i.id, group: i.group, name: i.name, unit: i.unit, norm, normLabel: normLabel(norm, i, sex) };
  });

  const ms = batch.measurements;
  const submitted = new Map((batch.results.get(membership.id) ?? []).map((r) => [r.measurement_id, r.submitted_at]));
  const values: ValueRow[] = batch.values.get(membership.id) ?? [];
  const blanks: BlankRow[] = batch.blanks.get(membership.id) ?? [];

  // Физнормативы и регулярность — общие для всех замеров (на сегодня)
  const fitness = fitnessScore(new Map((batch.lastFitness.get(membership.id) ?? []).map((f) => [f.norm_id, Number(f.value)])), stream);
  const st = batch.stats.get(membership.id)!;
  const reg = [st.taskRate ?? 0, st.statementDays ? st.statementsSent / st.statementDays : 0];
  const regularity = reg.reduce((a, b) => a + b, 0) / reg.length;

  const measurements = ms.map((m) => {
    const vals: Record<string, { value: number; comparator: string; status: Status }> = {};
    const summary = { filled: 0, normal: 0, border: 0, deviation: 0, unknown: 0, total: catalog.length };
    let scoreSum = 0;
    let scored = 0;
    for (const ind of catalog) {
      const v = values.find((x) => x.measurement_id === m.id && x.indicator_id === ind.id);
      if (v) {
        const value = Number(v.value);
        const status = statusOf(value, ind.norm);
        vals[ind.id] = { value, comparator: v.comparator, status };
        summary.filled++;
        if (status === 'normal') summary.normal++;
        else if (status === 'border') summary.border++;
        else if (status === 'unknown') summary.unknown++;
        else summary.deviation++;
      }
      if (ind.norm) {
        scored++;
        scoreSum += v ? scoreOf(Number(v.value), ind.norm)! : 0; // несданный показатель — ноль баллов
      }
    }
    const isSubmitted = submitted.has(m.id);
    const analysesScore = scored ? scoreSum / scored : null;
    let index: { total: number; analyses: number | null; fitness: number | null; regularity: number } | null = null;
    if (isSubmitted && analysesScore !== null) {
      const parts: [number, number][] = [[analysesScore, WEIGHTS.analyses], [regularity, WEIGHTS.regularity]];
      if (fitness !== null) parts.push([fitness, WEIGHTS.fitness]);
      const w = parts.reduce((a, [, x]) => a + x, 0);
      const total = parts.reduce((a, [s, x]) => a + s * x, 0) / w;
      index = { total: pct(total), analyses: pct(analysesScore), fitness: fitness === null ? null : pct(fitness), regularity: pct(regularity) };
    }
    return {
      id: m.id,
      name: m.name,
      opensOn: m.opens_on,
      deadline: m.deadline,
      open: !m.closed_at && m.opens_on <= today,
      submittedAt: submitted.get(m.id) ?? null,
      blanks: blanks
        .filter((b) => b.measurement_id === m.id)
        .map((b) => ({ id: b.id, fileName: b.file_name, mime: b.mime, size: b.size, createdAt: b.created_at })),
      values: vals,
      summary,
      index,
    };
  });

  const current = [...measurements].reverse().find((m) => m.open) ?? null;
  return {
    sex,
    groups: GROUPS,
    catalog,
    targetIndex: stream.target_index ?? 75,
    weights: WEIGHTS,
    measurements,
    currentId: current?.id ?? null,
  };
}

const pct = (x: number) => Math.round(x * 100);

/** Физнормативы: среднее по нормативам потока от последнего значения к норме, не выше 100%. */
function fitnessScore(last: Map<string, number>, stream: StreamRow): number | null {
  const norms = (stream.norms as { id: string; norm: number }[]) ?? [];
  if (!norms.length || (stream.modules as { steps?: boolean })?.steps === false) return null;
  let sum = 0;
  for (const n of norms) {
    const v = last.get(n.id);
    sum += v !== undefined ? Math.min(1, v / n.norm) : 0;
  }
  return sum / norms.length;
}

/** Короткая сводка для экрана «Сегодня» и профиля. */
export function shortSummary(a: Awaited<ReturnType<typeof buildAnalyses>>) {
  const cur = a.measurements.find((m) => m.id === a.currentId);
  const lastIndex = [...a.measurements].reverse().find((m) => m.index)?.index?.total ?? null;
  return {
    current: cur ? { id: cur.id, name: cur.name, deadline: cur.deadline, submitted: !!cur.submittedAt } : null,
    index: lastIndex,
    targetIndex: a.targetIndex,
  };
}

export type { Range };
