/**
 * Образец программы VECTOR PRO — график мероприятий с бумажного календаря VP61.
 * День 0 — первый день I Weekend (в образце это пятница). Длина — в днях.
 * В названиях {N} — номер потока, {N-1} — предыдущего, {N+1} и {N+2} — следующих.
 */
import { addDays } from './lib/time.js';

type Kind = 'startup' | 'trainer' | 'buddy' | 'family' | 'weekend' | 'vector' | 'farewell' | 'special';

/** [вид, название, день от начала, длина в днях, время] */
const PROGRAM: [Kind, string, number, number, string][] = [
  ['weekend', 'I Weekend VP{N}', 0, 3, ''],
  ['startup', 'Встреча по стартапу', 3, 1, '06:00'],
  ['special', 'Защита стартапа', 5, 1, '19:00–21:00'],
  ['special', 'Золотая рыбка', 6, 1, ''],
  ['family', 'День семьи', 9, 1, ''],
  ['startup', 'Встреча по стартапу', 10, 1, '06:00'],
  ['trainer', 'Встреча с тренером', 12, 1, ''],
  ['trainer', 'Встреча с тренером', 13, 1, ''],
  ['family', 'День семьи', 16, 1, ''],
  ['startup', 'Встреча по стартапу', 17, 1, '06:00'],
  ['buddy', 'День бадди', 20, 1, ''],
  ['family', 'День семьи', 23, 1, ''],
  ['startup', 'Встреча по стартапу', 24, 1, '06:00'],
  ['buddy', 'День бадди', 27, 1, ''],
  ['special', 'Дневная охота', 29, 1, '10:00–17:00'],
  ['family', 'День семьи', 30, 1, ''],
  ['trainer', 'Встреча с тренером', 31, 1, ''],
  ['trainer', 'Встреча с тренером', 32, 1, ''],
  ['farewell', 'Проводы VP{N-1} на III Weekend', 33, 1, '06:00–08:00'],
  ['family', 'День семьи', 34, 1, ''],
  ['farewell', 'Встреча VP{N-1} с III Weekend', 37, 1, '18:00–00:00'],
  ['startup', 'Встреча по стартапу', 38, 1, '06:00'],
  ['vector', 'Vector {N+1} · Part 1', 40, 5, ''],
  ['startup', 'Встреча по стартапу', 45, 1, '06:00'],
  ['family', 'День семьи', 48, 1, ''],
  ['weekend', 'II Weekend VP{N}', 49, 3, ''],
  ['startup', 'Встреча по стартапу', 52, 1, '06:00'],
  ['vector', 'Vector {N+1} · Part 2', 54, 5, ''],
  ['startup', 'Встреча по стартапу', 59, 1, '06:00'],
  ['buddy', 'День бадди', 62, 1, ''],
  ['family', 'День семьи', 65, 1, ''],
  ['startup', 'Встреча по стартапу', 66, 1, '06:00'],
  ['buddy', 'День бадди', 69, 1, ''],
  ['special', 'Расстановки', 72, 1, ''],
  ['trainer', 'Встреча с тренером', 73, 1, ''],
  ['trainer', 'Встреча с тренером', 74, 1, ''],
  ['buddy', 'День бадди', 76, 1, ''],
  ['buddy', 'День бадди', 79, 1, ''],
  ['startup', 'Встреча по стартапу', 80, 1, '06:00'],
  ['buddy', 'День бадди', 83, 1, ''],
  ['special', 'Банный день', 86, 1, ''],
  ['trainer', 'Встреча с тренером', 87, 1, ''],
  ['trainer', 'Встреча с тренером', 88, 1, ''],
  ['buddy', 'День бадди', 90, 1, ''],
  ['special', 'Ночная охота', 92, 1, 'с 19:00'],
  ['buddy', 'День бадди', 93, 1, ''],
  ['startup', 'Встреча по стартапу', 94, 1, '06:00'],
  ['farewell', 'Проводы VP{N} на III Weekend', 96, 1, '06:00–08:00'],
  ['special', 'Таинственный вечер', 96, 1, '19:00–23:00'],
  ['buddy', 'День бадди', 97, 1, ''],
  ['weekend', 'III Weekend VP{N}', 98, 3, ''],
  ['vector', 'Vector {N+2} · Part 1', 103, 5, ''],
];

/** День недели первого дня программы в образце: 5 — пятница. */
export const PROGRAM_WEEKDAY = 5;
export const PROGRAM_SIZE = PROGRAM.length;
export const PROGRAM_DAYS = Math.max(...PROGRAM.map(([, , at, len]) => at + len));

/** Номер потока из названия: «VP62», «Поток 62», «VECTOR PRO 63» → 62, 63. Нет числа — номер из образца. */
export function streamNumber(name: string): number {
  const m = name.match(/\d+/);
  return m ? Number(m[0]) : 61;
}

/** События программы, если I Weekend начинается в startDate. */
export function programEvents(startDate: string, n: number) {
  const title = (t: string) =>
    t.replace('{N-1}', String(n - 1)).replace('{N+1}', String(n + 1)).replace('{N+2}', String(n + 2)).replace('{N}', String(n));
  return PROGRAM.map(([kind, t, at, len, time]) => ({
    kind,
    title: title(t),
    startDate: addDays(startDate, at),
    endDate: addDays(startDate, at + len - 1),
    time,
  }));
}
