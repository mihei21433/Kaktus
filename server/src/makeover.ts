/**
 * Make Over: контрольные дни, кадры, направления индекса образа, цветотипы и стандартный план WOW 14.
 * Палитры цветотипов и подписи — в приложении; сервер хранит только идентификаторы.
 */
import type { Queryable } from './db/index.js';
import type { AuthService } from './auth.js';
import { diffDaysKeys } from './lib/time.js';

export const CHECKPOINTS = [1, 14, 30, 60, 90] as const;
export const MARK_CHECKPOINTS = [14, 30, 60, 90] as const;
export const SHOTS = ['front', 'profile', 'full'] as const;
export const AREAS = ['hair', 'skin', 'color', 'wardrobe', 'makeup', 'posture', 'gait', 'voice', 'presence'] as const;
export const SEASONS = [
  'light-spring',
  'warm-spring',
  'bright-spring',
  'light-summer',
  'cool-summer',
  'soft-summer',
  'soft-autumn',
  'warm-autumn',
  'deep-autumn',
  'deep-winter',
  'cool-winter',
  'bright-winter',
] as const;
export const PLAN_DAYS = 14;
export const MAX_ITEMS = 8;
/** Форматы фото: показываются на всех телефонах и в браузере (HEIC — нет). */
export const PHOTO_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export type PlanDay = { title: string; items: string[] };

/** Стандартный план первых 14 дней. Тренер может заменить его своим для потока. */
export const DEFAULT_PLAN: PlanDay[] = [
  {
    title: 'Точка А',
    items: [
      'Сфотографируйтесь без макияжа и фильтров: анфас, профиль, в полный рост (раздел «Фото»)',
      'Запишите видео: походка и минута о себе — его вы сравните с днём 14',
      'Заведите доску «Мой новый образ» в Pinterest — 10 и больше картинок',
    ],
  },
  {
    title: 'Диагностика: цвет',
    items: ['Пройдите тест цветотипа (раздел «Цветотип»)', 'Найдите дома 5 вещей своих цветов и 5 — не своих'],
  },
  {
    title: 'Диагностика: волосы, уход, гардероб',
    items: [
      'Опишите, что хотите изменить в волосах: цвет, длину, форму',
      'Запишите свой уход сейчас: что, когда и как часто',
      'Сфотографируйте гардероб и отложите вещи не своих цветов',
    ],
  },
  {
    title: 'Новый образ: мудборд',
    items: [
      'Выберите направление: Quiet Luxury, Clean Aesthetic, Dark Feminine, Avant-garde, Masculine Power или Modern Gentleman',
      'Соберите мудборд: 3 причёски, 5 образов, 3 варианта макияжа или груминга',
    ],
  },
  {
    title: 'Согласование концепции',
    items: ['Покажите мудборд тренеру и согласуйте концепцию', 'Запишитесь к мастеру на стрижку или окрашивание (дни 6–9)'],
  },
  { title: 'Волосы', items: ['Стрижка или окрашивание по согласованной концепции', 'Сфотографируйте результат при дневном свете'] },
  { title: 'Брови и лицо', items: ['Коррекция формы бровей', 'Базовый уход: очищение, увлажнение, SPF'] },
  {
    title: 'Укладка и груминг',
    items: ['Освойте укладку, которую сможете повторить за 10 минут', 'Мужчинам — форма бороды и усов, женщинам — тон и базовый макияж'],
  },
  {
    title: 'Ревизия гардероба',
    items: ['Уберите вещи не по размеру и не своих цветов', 'Составьте список покупок — не больше 5 вещей'],
  },
  {
    title: 'Навык: макияж или груминг',
    items: ['Повторите урок макияжа или груминга и сфотографируйте результат', 'Проверьте цвета у лица при дневном свете'],
  },
  { title: 'Три образа', items: ['Соберите 3 новых образа', 'Сфотографируйте каждый в полный рост'] },
  {
    title: 'Осанка и походка',
    items: ['10 минут у стены: затылок, лопатки и ягодицы касаются стены', 'Запишите видео походки и сравните с днём 1'],
  },
  {
    title: 'Самопрезентация',
    items: ['Запишите минуту «кто я теперь» в новом образе', 'Подготовьте образ к съёмке: одежда, причёска, макияж или груминг'],
  },
  {
    title: 'FIRST REVEAL',
    items: ['Те же три кадра, что в день 1: анфас, профиль, в полный рост', 'Сравните «до и после» в разделе «Фото»'],
  },
];

/** День Make Over (1…) от даты старта; до старта и без даты — null. */
export function makeoverDay(start: string | null, today: string): number | null {
  if (!start || today < start) return null;
  return diffDaysKeys(today, start) + 1;
}

/** Текущий контрольный день — последний наступивший. */
export function currentCheckpoint(day: number | null): number {
  if (!day) return 1;
  return [...CHECKPOINTS].reverse().find((c) => c <= day) ?? 1;
}

type Mark = { area: string; checkpoint: number; level: number };

/** Индекс образа — по последнему контрольному дню с отметками: доля «получилось» (в процессе — половина). */
export function beautyIndex(marks: Mark[]): { checkpoint: number; value: number; marked: number } | null {
  const cps = MARK_CHECKPOINTS.filter((c) => marks.some((m) => m.checkpoint === c));
  const cp = cps.at(-1);
  if (!cp) return null;
  const at = marks.filter((m) => m.checkpoint === cp);
  const sum = at.reduce((s, m) => s + m.level, 0);
  return { checkpoint: cp, value: Math.round((sum / (AREAS.length * 2)) * 100), marked: at.length };
}

export function streamPlan(plan: unknown): { plan: PlanDay[]; custom: boolean } {
  if (Array.isArray(plan) && plan.length === PLAN_DAYS) return { plan: plan as PlanDay[], custom: true };
  return { plan: DEFAULT_PLAN, custom: false };
}

/** Всё о Make Over участника: и для него самого, и для команды потока. Ссылки на фото — на 30 минут. */
export async function buildMakeover(q: Queryable, auth: AuthService, membershipId: string, streamId: string, today: string) {
  const [s] = await q.query<{ makeover_start: string | null; makeover_plan: unknown }>(
    'select makeover_start::text as makeover_start, makeover_plan from streams where id = $1',
    [streamId],
  );
  const [p] = await q.query<{ photo_consent_at: Date | null; season: string | null; season_confirmed: boolean }>(
    'select photo_consent_at, season, season_confirmed from makeover_profiles where membership_id = $1',
    [membershipId],
  );
  const photos = await q.query<{ id: string; checkpoint: number; shot: string; created_at: Date }>(
    'select id, checkpoint, shot, created_at from makeover_photos where membership_id = $1 order by checkpoint, shot',
    [membershipId],
  );
  const done = await q.query<{ day: number; item: number }>('select day, item from makeover_done where membership_id = $1 order by day, item', [membershipId]);
  const marks = await q.query<Mark>('select area, checkpoint, level from makeover_marks where membership_id = $1', [membershipId]);
  const { plan, custom } = streamPlan(s?.makeover_plan);
  const day = makeoverDay(s?.makeover_start ?? null, today);
  const doneMap: Record<number, number[]> = {};
  for (const d of done) if (d.item < (plan[d.day - 1]?.items.length ?? 0)) (doneMap[d.day] ??= []).push(d.item);
  return {
    start: s?.makeover_start ?? null,
    day,
    checkpoint: currentCheckpoint(day),
    plan,
    planCustom: custom,
    done: doneMap,
    consent: !!p?.photo_consent_at,
    season: p?.season ?? null,
    seasonConfirmed: !!p?.season_confirmed,
    photos: await Promise.all(
      photos.map(async (ph) => ({ id: ph.id, checkpoint: ph.checkpoint, shot: ph.shot, createdAt: ph.created_at, url: `/v1/files/makeover/${await auth.makeoverToken(ph.id)}` })),
    ),
    marks,
    index: beautyIndex(marks),
  };
}

export function planProgress(plan: PlanDay[], done: { day: number; item: number }[]) {
  const total = plan.reduce((s, d) => s + d.items.length, 0);
  const n = done.filter((d) => d.item < (plan[d.day - 1]?.items.length ?? 0)).length;
  return { done: n, total };
}
