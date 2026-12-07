/**
 * Сферы рабочего стола участника: Отношения · Финансы · Здоровье, ниже Вовлечение · Личный блог,
 * дальше — свои цели тренера/участника. Сфера = цель потока (по названию) + особые разделы
 * (у «Здоровья» — шаги, анализы, индекс; у «Блога» — публикации).
 */
import type { Ionicons } from '@/ui';
import { goalProgress, tasksForDate } from '@/data/store';
import { AppState, Goal, Task, visibleGoals } from '@/data/types';
import { colors } from '@/theme';

export type SphereKind = 'relations' | 'finance' | 'health' | 'engagement' | 'blog' | 'custom';

export type Sphere = {
  /** Ключ в адресе экрана: kind, а у своих целей — id цели */
  key: string;
  kind: SphereKind;
  title: string;
  color: string;
  dim: string;
  icon: keyof typeof Ionicons.glyphMap;
  goal?: Goal;
  /** Раздел ещё не наполнен (Вовлечение) */
  soon?: boolean;
};

const BASE: { kind: Exclude<SphereKind, 'custom'>; title: string; match: RegExp | null; color: string; dim: string; icon: Sphere['icon'] }[] = [
  { kind: 'relations', title: 'Отношения', match: /отношени/i, color: colors.red, dim: colors.redDim, icon: 'heart-outline' },
  { kind: 'finance', title: 'Финансы', match: /финанс|деньг|доход/i, color: colors.orange, dim: colors.orangeDim, icon: 'wallet-outline' },
  { kind: 'health', title: 'Здоровье', match: /здоров/i, color: colors.green, dim: colors.greenDim, icon: 'pulse-outline' },
  { kind: 'engagement', title: 'Вовлечение', match: null, color: colors.textMuted, dim: colors.cardAlt, icon: 'people-outline' },
  { kind: 'blog', title: 'Личный блог', match: /бренд|блог/i, color: colors.purple, dim: colors.purpleDim, icon: 'logo-instagram' },
];

/** Сферы участника в порядке рабочего стола: [верхний ряд, нижний ряд, свои цели]. */
export function spheres(state: AppState): { top: Sphere[]; bottom: Sphere[]; extra: Sphere[] } {
  const goals = visibleGoals(state.goals);
  const modules = state.membership.stream?.modules;
  const used = new Set<string>();
  const all: Sphere[] = [];
  for (const b of BASE) {
    const goal = b.match ? goals.find((g) => !used.has(g.id) && b.match!.test(g.title)) : undefined;
    if (goal) used.add(goal.id);
    // без цели сфера остаётся, только если у неё есть свой раздел
    const keep = goal || b.kind === 'engagement' || (b.kind === 'health' && (modules?.steps || modules?.analyses)) || (b.kind === 'blog' && modules?.blog);
    if (!keep) continue;
    all.push({ key: b.kind, kind: b.kind, title: b.title, color: b.color, dim: b.dim, icon: b.icon, goal, soon: b.kind === 'engagement' });
  }
  const extra: Sphere[] = goals
    .filter((g) => !used.has(g.id))
    .map((g) => ({ key: g.id, kind: 'custom', title: g.title, color: g.color, dim: colors.cardAlt, icon: 'flag-outline', goal: g }));
  return {
    top: all.filter((s) => s.kind === 'relations' || s.kind === 'finance' || s.kind === 'health'),
    bottom: all.filter((s) => s.kind === 'engagement' || s.kind === 'blog'),
    extra,
  };
}

export function sphereByKey(state: AppState, key: string): Sphere | undefined {
  const s = spheres(state);
  return [...s.top, ...s.bottom, ...s.extra].find((x) => x.key === key);
}

/** Шаги (задачи) сферы на день. */
export function sphereTasks(tasks: Task[], s: Sphere, date: string): Task[] {
  return s.goal ? tasksForDate(tasks, date).filter((t) => t.goalId === s.goal!.id) : [];
}

/** Процент в углу плитки: у «Здоровья» — индекс здоровья, у остальных — выполнение цели (по критериям). */
export function sphereBadge(state: AppState, s: Sphere): { value: string; label: string } | null {
  if (s.soon) return { value: '—', label: 'скоро' };
  if (s.kind === 'health') {
    const idx = state.analyses?.index;
    if (state.membership.stream?.modules.analyses) return { value: idx == null ? '—' : `${idx}%`, label: 'индекс' };
  }
  if (!s.goal?.result) return null;
  return { value: `${Math.round(goalProgress(s.goal) * 100)}%`, label: 'цель' };
}
