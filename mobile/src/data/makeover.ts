/** Make Over: данные участника, действия и демо-режим (данные только на телефоне, фото не отправляются). */
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { addDays, todayKey } from '@/lib/date';
import type { Shot } from '@/lib/makeover';
import { api, API_URL, upload } from './api';
import { useQuery } from './mod';
import { useApp } from './store';

export type PlanDay = { title: string; items: string[] };
export type MakeoverPhoto = { id: string; checkpoint: number; shot: Shot; url: string; createdAt: string };
export type Mark = { area: string; checkpoint: number; level: number };
export type Makeover = {
  start: string | null;
  day: number | null;
  checkpoint: number;
  plan: PlanDay[];
  planCustom: boolean;
  done: Record<string, number[]>;
  consent: boolean;
  season: string | null;
  seasonConfirmed: boolean;
  photos: MakeoverPhoto[];
  marks: Mark[];
  index: { checkpoint: number; value: number; marked: number } | null;
  /** ИИ-разбор настроен на сервере (есть ключ) */
  aiAvailable: boolean;
  aiConsent: boolean;
  /** Последний готовый разбор */
  ai: { id: string; model: string; createdAt: string; result: LookResult } | null;
  /** Последний запуск, если он ещё идёт или не удался */
  aiRun: { status: 'pending' | 'failed'; error: string | null; createdAt: string } | null;
  aiLeft: number;
  /** Примерка образа настроена на сервере (есть ключ сервиса генерации) */
  looksAvailable: boolean;
  looksConsent: boolean;
  looks: Look[];
  /** Сколько примерок можно сделать сейчас (с учётом суточного лимита) и сколько осталось на всю программу */
  looksLeft: number;
  looksTotalLeft: number;
  lookOptions: LookOptions;
};

export type LookKind = 'hair' | 'face' | 'style';
export type Look = {
  id: string;
  kind: LookKind;
  label: string;
  status: 'pending' | 'done' | 'failed';
  error: string | null;
  chosen: boolean;
  createdAt: string;
  url: string | null;
};
/** Что можно примерить: готовые варианты и подсказки ИИ-разбора (fromAi). */
export type LookOptions = { sex: 'female' | 'male' | null; cuts: string[]; colors: string[]; face: string[]; styles: string[]; fromAi: string[] };
export type TryOn = { kind: 'hair'; cut: string; color: string } | { kind: 'face'; face: string } | { kind: 'style'; style: string };

/** Ответ ИИ-разбора (схема задаётся на сервере, server/src/makeover-ai.ts). */
export type LookResult = {
  photoQuality: { ok: boolean; issues: string[] };
  color: {
    season: string;
    confidence: 'low' | 'medium' | 'high';
    undertone: 'warm' | 'cool' | 'neutral';
    contrast: 'low' | 'medium' | 'high';
    depth: 'light' | 'medium' | 'deep';
    chroma: 'soft' | 'medium' | 'bright';
    why: string;
    alternative: string | null;
  };
  face: { shape: string; features: string };
  hair: { cuts: string[]; colors: string[]; avoid: string; masterNote: string };
  brows: string;
  makeupOrGrooming: string;
  skin: string;
  style: { direction: string; why: string; silhouettes: string[]; keyPieces: string[]; avoid: string };
  first14: string[];
  summary: string;
};

/** Make Over потока для команды: дата старта, план, строка по каждому участнику. */
export type StreamMakeover = {
  stream: { id: string; name: string };
  start: string | null;
  day: number | null;
  plan: PlanDay[];
  planCustom: boolean;
  rows: {
    membershipId: string;
    name: string;
    avatarUrl: string | null;
    consent: boolean;
    photos: Record<string, number>;
    season: string | null;
    seasonConfirmed: boolean;
    plan: { done: number; total: number };
    index: { checkpoint: number; value: number } | null;
  }[];
};

/** Адрес фото: с сервера — относительный, в демо — файл на телефоне. */
export const photoUri = (url: string) => (/^(https?|file|blob|data|content):/.test(url) ? url : API_URL + url);

export const isDone = (m: Makeover, day: number, item: number) => !!m.done[day]?.includes(item);
export function planCount(m: Makeover) {
  let done = 0;
  let total = 0;
  m.plan.forEach((d, i) => {
    total += d.items.length;
    done += (m.done[i + 1] ?? []).filter((x) => x < d.items.length).length;
  });
  return { done, total };
}

type Picked = { uri: string; mime: string };

/** Фото камерой или из галереи. null — передумал, 'denied' — нет доступа к камере. */
export async function pickPhoto(from: 'camera' | 'library'): Promise<Picked | null | 'denied'> {
  if (from === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return 'denied';
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.75 };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  return { uri: a.uri, mime: a.mimeType ?? 'image/jpeg' };
}

/* ---------- Демо: всё хранится в памяти телефона ---------- */

const DEMO_PLAN: PlanDay[] = [
  { title: 'Точка А', items: ['Сфотографируйтесь без макияжа и фильтров: анфас, профиль, в полный рост (раздел «Фото»)', 'Запишите видео: походка и минута о себе', 'Заведите доску «Мой новый образ» в Pinterest'] },
  { title: 'Диагностика: цвет', items: ['Пройдите тест цветотипа (раздел «Цветотип»)', 'Найдите дома 5 вещей своих цветов и 5 — не своих'] },
  { title: 'Диагностика: волосы, уход, гардероб', items: ['Опишите, что хотите изменить в волосах', 'Запишите свой уход сейчас', 'Сфотографируйте гардероб'] },
  { title: 'Новый образ: мудборд', items: ['Выберите визуальное направление', 'Соберите мудборд: 3 причёски, 5 образов, 3 варианта макияжа или груминга'] },
  { title: 'Согласование концепции', items: ['Покажите мудборд тренеру', 'Запишитесь к мастеру (дни 6–9)'] },
  { title: 'Волосы', items: ['Стрижка или окрашивание', 'Фото результата при дневном свете'] },
  { title: 'Брови и лицо', items: ['Коррекция формы бровей', 'Базовый уход: очищение, увлажнение, SPF'] },
  { title: 'Укладка и груминг', items: ['Укладка, которую повторите за 10 минут', 'Борода и усы или тон и базовый макияж'] },
  { title: 'Ревизия гардероба', items: ['Уберите вещи не по размеру и не своих цветов', 'Список покупок — не больше 5 вещей'] },
  { title: 'Навык: макияж или груминг', items: ['Повторите урок и сфотографируйте результат', 'Проверьте цвета у лица при дневном свете'] },
  { title: 'Три образа', items: ['Соберите 3 новых образа', 'Сфотографируйте каждый в полный рост'] },
  { title: 'Осанка и походка', items: ['10 минут у стены', 'Видео походки — сравните с днём 1'] },
  { title: 'Самопрезентация', items: ['Минута «кто я теперь» на видео', 'Подготовьте образ к съёмке'] },
  { title: 'FIRST REVEAL', items: ['Те же три кадра, что в день 1', 'Сравните «до и после» в разделе «Фото»'] },
];

let demo: Makeover = {
  start: addDays(todayKey(), -2),
  day: 3,
  checkpoint: 1,
  plan: DEMO_PLAN,
  planCustom: false,
  done: { 1: [0, 2], 2: [1] },
  consent: false,
  season: null,
  seasonConfirmed: false,
  photos: [],
  marks: [],
  index: null,
  // в демо фото не уходят с телефона, поэтому и ИИ-разбора нет
  aiAvailable: false,
  aiConsent: false,
  ai: null,
  aiRun: null,
  aiLeft: 0,
  looksAvailable: false,
  looksConsent: false,
  looks: [],
  looksLeft: 0,
  looksTotalLeft: 0,
  lookOptions: { sex: null, cuts: [], colors: [], face: [], styles: [], fromAi: [] },
};
const listeners = new Set<() => void>();
const setDemo = (fn: (m: Makeover) => Makeover) => {
  demo = fn(demo);
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/* ---------- Хук экрана ---------- */

export function useMakeover() {
  const { state } = useApp();
  const isDemo = !!state.demo;
  const q = useQuery<Makeover>(isDemo ? null : '/v1/me/makeover');
  const demoData = useSyncExternalStore(subscribe, () => demo);
  const reload = q.reload;
  const pending = !isDemo && (q.data?.aiRun?.status === 'pending' || !!q.data?.looks?.some((l) => l.status === 'pending'));

  // ИИ-разбор и примерка идут в фоне на сервере — проверяем готовность раз в 4 секунды
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void reload(), 4000);
    return () => clearInterval(t);
  }, [pending, reload]);

  const run = useCallback(
    async (server: () => Promise<unknown>, local: (m: Makeover) => Makeover) => {
      if (isDemo) setDemo(local);
      else {
        await server();
        await reload();
      }
    },
    [isDemo, reload],
  );

  const actions = {
    setDone: (day: number, item: number, done: boolean) =>
      run(
        () => api('PUT', '/v1/me/makeover/done', { day, item, done }),
        (m) => {
          const cur = (m.done[day] ?? []).filter((x) => x !== item);
          return { ...m, done: { ...m.done, [day]: done ? [...cur, item] : cur } };
        },
      ),
    consent: () => run(() => api('POST', '/v1/me/makeover/consent'), (m) => ({ ...m, consent: true })),
    withdraw: () => run(() => api('DELETE', '/v1/me/makeover/consent'), (m) => ({ ...m, consent: false, photos: [] })),
    setSeason: (season: string) => run(() => api('PUT', '/v1/me/makeover/season', { season }), (m) => ({ ...m, season, seasonConfirmed: false })),
    uploadPhoto: (checkpoint: number, shot: Shot, f: Picked) =>
      run(
        async () => {
          const blob = await (await fetch(f.uri)).blob();
          await upload(`/v1/me/makeover/photos/${checkpoint}/${shot}`, blob, f.mime === 'image/png' || f.mime === 'image/webp' ? f.mime : 'image/jpeg');
        },
        (m) => ({
          ...m,
          photos: [
            ...m.photos.filter((p) => !(p.checkpoint === checkpoint && p.shot === shot)),
            { id: `${checkpoint}-${shot}-${Date.now()}`, checkpoint, shot, url: f.uri, createdAt: new Date().toISOString() },
          ],
        }),
      ),
    aiConsent: () => run(() => api('POST', '/v1/me/makeover/ai-consent'), (m) => m),
    aiWithdraw: () => run(() => api('DELETE', '/v1/me/makeover/ai-consent'), (m) => m),
    runAi: () => run(() => api('POST', '/v1/me/makeover/ai'), (m) => m),
    looksConsent: () => run(() => api('POST', '/v1/me/makeover/looks-consent'), (m) => m),
    looksWithdraw: () => run(() => api('DELETE', '/v1/me/makeover/looks-consent'), (m) => m),
    tryOn: (body: TryOn) => run(() => api('POST', '/v1/me/makeover/looks', body), (m) => m),
    chooseLook: (id: string, chosen: boolean) =>
      run(() => api('PUT', `/v1/me/makeover/looks/${id}/chosen`, { chosen }), (m) => ({ ...m, looks: m.looks.map((l) => (l.id === id ? { ...l, chosen } : l)) })),
    removeLook: (id: string) => run(() => api('DELETE', `/v1/me/makeover/looks/${id}`), (m) => ({ ...m, looks: m.looks.filter((l) => l.id !== id) })),
    removePhoto: (id: string) => run(() => api('DELETE', `/v1/me/makeover/photos/${id}`), (m) => ({ ...m, photos: m.photos.filter((p) => p.id !== id) })),
  };

  return { data: isDemo ? demoData : q.data, error: isDemo ? null : q.error, loading: isDemo ? false : q.loading, reload, actions, demo: isDemo };
}
