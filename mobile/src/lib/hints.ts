/**
 * Помощник участника без ИИ: подсказки по правилам из собственных отметок.
 * Считается на телефоне (работает и в демо), ничего не отправляет. Медицинских советов не даёт.
 */
import { tasksForDate } from '@/data/store';
import { AppState, streamHorizons, visibleGoals } from '@/data/types';
import { addDays, diffDays, formatNumber, plural } from '@/lib/date';

export type Hint = {
  id: string;
  tone: 'warn' | 'info' | 'praise';
  title: string;
  text: string;
  action?: { label: string; href: string; params?: Record<string, string> };
};

const days = (n: number) => `${n} ${plural(n, ['день', 'дня', 'дней'])}`;

export function buildHints(state: AppState, today: string): Hint[] {
  const stream = state.membership.stream;
  if (!stream) return [];
  const joined = [stream.startDate, state.membership.requestedAt?.slice(0, 10) ?? stream.startDate].sort()[1];
  const past = (n: number) => Array.from({ length: n }, (_, i) => addDays(today, -(i + 1))).filter((d) => d >= joined);
  const out: Hint[] = [];

  for (const g of visibleGoals(state.goals)) {
    if (g.required && !g.result.trim())
      out.push({
        id: `goal-${g.id}`,
        tone: 'warn',
        title: `Заполните цель «${g.title}»`,
        text: 'Модератор отметил её обязательной. Напишите, какой результат хотите получить.',
        action: { label: 'Заполнить', href: '/goal/[id]', params: { id: g.id } },
      });
  }

  if (stream.modules.statements && !state.statements[today]) {
    const missed = past(2).filter((d) => !state.statements[d]);
    if (missed.length === 2)
      out.push({
        id: 'statements',
        tone: 'warn',
        title: 'Два дня без заявления',
        text: 'Начните день с утреннего заявления — хватит 30 секунд голосом.',
        action: { label: 'Записать', href: '/statement' },
      });
  }

  if (stream.modules.steps && (state.steps[today] ?? 0) < stream.stepsThreshold) {
    let n = 0;
    for (const d of past(14)) {
      const v = state.steps[d];
      if (v === undefined || v >= stream.stepsThreshold) break;
      n++;
    }
    if (n >= 3)
      out.push({
        id: 'steps',
        tone: 'warn',
        title: `${days(n)} подряд шагов меньше ${formatNumber(stream.stepsThreshold)}`,
        text: 'Добавьте сегодня прогулку на 20 минут — это примерно 2 500 шагов.',
        action: { label: 'Шаги', href: '/steps' },
      });
  }

  const [yesterday] = past(1);
  if (yesterday) {
    const t = tasksForDate(state.tasks, yesterday);
    const done = t.filter((x) => x.completions[yesterday]).length;
    if (t.length >= 2 && done / t.length < 0.5)
      out.push({
        id: 'tasks',
        tone: 'info',
        title: `Вчера выполнено ${done} из ${t.length} задач`,
        text: 'Если задач слишком много — оставьте главные. Меньше, но каждый день — лучше, чем много и иногда.',
        action: { label: 'Все задачи', href: '/tasks' },
      });
  }

  const horizons = streamHorizons(stream);
  for (const i of state.interim) {
    const h = horizons.find((x) => x.id === i.horizon);
    if (!h || !i.target || i.progress >= i.target) continue;
    const left = diffDays(addDays(i.startDate, h.days - 1), today);
    if (left < 0 || left > 3) continue;
    out.push({
      id: `interim-${i.id}`,
      tone: 'info',
      title: left === 0 ? `Сегодня срок: ${i.text}` : `До срока «${i.text}» — ${days(left)}`,
      text: `Сейчас ${i.progress} из ${i.target}${i.unit ? ` ${i.unit}` : ''}.`,
      action: { label: 'К цели', href: '/goal/[id]', params: { id: i.goalId } },
    });
  }

  if (stream.modules.statements) {
    let streak = state.statements[today] ? 1 : 0;
    for (const d of past(60)) {
      if (!state.statements[d]) break;
      streak++;
    }
    if (streak >= 7)
      out.push({ id: `streak-${streak}`, tone: 'praise', title: `${days(streak)} подряд с заявлением`, text: 'Отличная серия — так и формируется привычка. Продолжайте!' });
  }

  const order = { warn: 0, info: 1, praise: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}
