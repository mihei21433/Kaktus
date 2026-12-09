import { tasksForDate } from '@/data/store';
import { AppState } from '@/data/types';
import { addDays, todayKey } from './date';

export type DayStatus = 'done' | 'partial' | 'miss' | 'none';

export function dayStatus(s: AppState, date: string): DayStatus {
  const start = s.membership.stream?.startDate ?? date;
  if (date < start || date > todayKey()) return 'none';
  const tasks = tasksForDate(s.tasks, date);
  const done = tasks.filter((t) => t.completions[date]).length;
  if (!tasks.length) return s.statements[date] ? 'done' : 'none';
  if (done === tasks.length) return 'done';
  if (done > 0 || s.statements[date]) return 'partial';
  return date === todayKey() ? 'none' : 'miss';
}

export function lastDays(n: number): string[] {
  const t = todayKey();
  return Array.from({ length: n }, (_, i) => addDays(t, i - n + 1));
}

/** Активный день — как на сервере (server/src/stats.ts): отмечена задача, есть заявление или шаги. */
function activeDay(s: AppState, d: string): boolean {
  return tasksForDate(s.tasks, d).some((t) => t.completions[d]) || !!s.statements[d] || typeof s.steps[d] === 'number';
}

/** С какого дня считаем статистику: дата вступления (как в досье), иначе старт потока. */
function memberSince(s: AppState): string {
  const start = s.membership.stream?.startDate ?? '';
  const joined = s.membership.joinedOn ?? '';
  return joined > start ? joined : start;
}

/** Серия: подряд идущие активные дни, считая от сегодня (или от вчера, если сегодня ещё пусто). */
export function streak(s: AppState): number {
  const start = memberSince(s);
  let d = todayKey();
  if (!activeDay(s, d)) d = addDays(d, -1);
  let n = 0;
  while (d >= start && activeDay(s, d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

/**
 * Задачи и шаги «за 7 дней» — те же цифры, что видит команда в досье:
 * 7 полных дней до вчера; если в них нет задач (шагов) — берётся сегодняшний день.
 */
export function weekStats(s: AppState): { rate: number | null; avgSteps: number | null } {
  const today = todayKey();
  const since = memberSince(s);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, -1 - i)).filter((d) => d >= since);
  const hasTasks = week.some((d) => tasksForDate(s.tasks, d).length > 0);
  const hasSteps = week.some((d) => typeof s.steps[d] === 'number');
  return { rate: taskRate(s, hasTasks ? week : [today]), avgSteps: avgSteps(s, hasSteps ? week : [today]) };
}

export function taskRate(s: AppState, days: string[]): number | null {
  let total = 0;
  let done = 0;
  for (const d of days) {
    const tasks = tasksForDate(s.tasks, d);
    total += tasks.length;
    done += tasks.filter((t) => t.completions[d]).length;
  }
  return total ? done / total : null;
}

export function avgSteps(s: AppState, days: string[]): number | null {
  const vals = days.map((d) => s.steps[d]).filter((v): v is number => typeof v === 'number');
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
