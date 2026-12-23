/**
 * Шаги из телефона.
 * Android — Health Connect: туда пишут Samsung Health, Google Fit, Mi Fitness, Zepp, Huawei Health, Garmin и браслеты.
 * iPhone — «Здоровье» (HealthKit): шаги iPhone, Apple Watch и приложений, которые пишут в «Здоровье».
 * Участник один раз даёт разрешение — только на чтение шагов.
 *
 * Правила подсчёта за день:
 * - шаги, введённые вручную в этих приложениях, не учитываются (RECORDING_METHOD_MANUAL_ENTRY);
 * - если шаги пишут несколько приложений сразу (часы и телефон), берём одно — с наибольшим итогом за день,
 *   чтобы не сложить одни и те же шаги дважды.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';

import { addDays } from '@/lib/date';

type HC = typeof import('react-native-health-connect');
type HK = typeof import('@kingstinct/react-native-healthkit');
// Модули есть только в приложении для своей платформы; в браузере не загружаем
/* eslint-disable @typescript-eslint/no-require-imports */
const hc: HC | null = Platform.OS === 'android' ? require('react-native-health-connect') : null;
const hk: HK | null = Platform.OS === 'ios' ? require('@kingstinct/react-native-healthkit') : null;
/* eslint-enable @typescript-eslint/no-require-imports */
const STEP_COUNT = 'HKQuantityTypeIdentifierStepCount' as const;

export const PHONE_STEPS_SUPPORTED = !!(hc || hk);
export const PHONE_STEPS_IOS = !!hk;
/** Источник для сервера */
export const PHONE_STEPS_SOURCE = hk ? 'apple_health' : 'health_connect';
const CONNECTED_KEY = 'kaktus:health-steps:v1';
const MANUAL_ENTRY = 3;
const PLAY_HEALTH_CONNECT = 'market://details?id=com.google.android.apps.healthdata';

export type PhoneStepsStatus = 'unsupported' | 'needs_install' | 'needs_update' | 'not_connected' | 'connected';
export type DaySteps = { count: number; origin: string | null };

let initialized = false;
async function init(): Promise<boolean> {
  if (!hc) return false;
  if (initialized) return true;
  try {
    initialized = await hc.initialize();
  } catch {
    initialized = false;
  }
  return initialized;
}

export async function phoneStepsStatus(): Promise<PhoneStepsStatus> {
  if (hk) {
    try {
      if (!(await hk.isHealthDataAvailableAsync())) return 'unsupported';
      // «Здоровье» не сообщает, разрешил ли человек чтение (так задумано Apple) — помним, что он подключал
      return (await phoneStepsWanted()) ? 'connected' : 'not_connected';
    } catch {
      return 'not_connected';
    }
  }
  if (!hc) return 'unsupported';
  try {
    const sdk = await hc.getSdkStatus();
    if (sdk === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE) return 'needs_install';
    if (sdk === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'needs_update';
    if (!(await init())) return 'needs_install';
    const granted = await hc.getGrantedPermissions();
    return granted.some((p) => p.recordType === 'Steps' && p.accessType === 'read') ? 'connected' : 'not_connected';
  } catch {
    return 'not_connected';
  }
}

export const openHealthConnectInStore = () => Linking.openURL(PLAY_HEALTH_CONNECT).catch(() => {});
/** Android — настройки Health Connect; iPhone — приложение «Здоровье» (Источники → Кактус). */
export const openHealthConnectSettings = () => {
  if (hk) void Linking.openURL('x-apple-health://').catch(() => Linking.openSettings());
  else hc?.openHealthConnectSettings();
};

/** Запросить разрешение: только чтение шагов. */
export async function connectPhoneSteps(): Promise<boolean> {
  if (hk) {
    try {
      const ok = await hk.requestAuthorization({ toRead: [STEP_COUNT] });
      if (ok) await AsyncStorage.setItem(CONNECTED_KEY, '1');
      return ok;
    } catch {
      return false;
    }
  }
  if (!hc || !(await init())) return false;
  try {
    // Только шаги. Чтение в фоне не просим: Google Play разрешает его лишь по особой заявке,
    // а шаги и так подтягиваются при каждом открытии приложения.
    const granted = await hc.requestPermission([{ accessType: 'read', recordType: 'Steps' }]);
    const ok = granted.some((p) => p.recordType === 'Steps');
    if (ok) await AsyncStorage.setItem(CONNECTED_KEY, '1');
    return ok;
  } catch {
    return false;
  }
}

/** Android: разрешено ли читать шаги в фоне (было у старых APK-сборок). iPhone — да. */
export async function phoneStepsBackgroundAllowed(): Promise<boolean> {
  if (hk) return true;
  if (!hc || !(await init())) return false;
  try {
    const granted = await hc.getGrantedPermissions();
    return granted.some((p) => p.recordType === 'BackgroundAccessPermission');
  } catch {
    return false;
  }
}

/** Участник подключал шаги на этом телефоне (быстрая проверка без обращения к Health Connect). */
export async function phoneStepsWanted(): Promise<boolean> {
  if (!hc && !hk) return false;
  return (await AsyncStorage.getItem(CONNECTED_KEY).catch(() => null)) === '1';
}

const localMidnight = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
};

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Итог дня: источник с наибольшей суммой (часы и телефон не складываются). */
function pickBest(dates: string[], byDay: Map<string, Map<string, number>>): Record<string, DaySteps> {
  const out: Record<string, DaySteps> = {};
  for (const d of dates) {
    const m = byDay.get(d);
    if (!m) continue;
    let best: DaySteps = { count: 0, origin: null };
    for (const [origin, count] of m) if (count > best.count) best = { count: Math.round(count), origin: origin === '?' ? null : origin };
    out[d] = best;
  }
  return out;
}

const add = (byDay: Map<string, Map<string, number>>, day: string, origin: string, n: number) => {
  const m = byDay.get(day) ?? byDay.set(day, new Map()).get(day)!;
  m.set(origin, (m.get(origin) ?? 0) + n);
};

/** iPhone: записи шагов из «Здоровья» без введённых вручную (HKWasUserEntered). */
async function readAppleSteps(dates: string[], from: Date, to: Date): Promise<Record<string, DaySteps>> {
  const samples = await hk!.queryQuantitySamples(STEP_COUNT, { limit: 0, unit: 'count', filter: { date: { startDate: from, endDate: to } } });
  const byDay = new Map<string, Map<string, number>>();
  for (const s of samples) {
    const meta = (s.metadata ?? {}) as Record<string, unknown>;
    if (meta.HKWasUserEntered === true || meta.HKWasUserEntered === 1) continue;
    add(byDay, dayOf(new Date(s.startDate)), s.sourceRevision?.source?.bundleIdentifier || '?', s.quantity);
  }
  return pickBest(dates, byDay);
}

/** Шаги по дням (даты — местные, ГГГГ-ММ-ДД). */
export async function readPhoneSteps(dates: string[]): Promise<Record<string, DaySteps>> {
  if (!dates.length) return {};
  const sorted = [...dates].sort();
  const from = localMidnight(sorted[0]);
  const to = localMidnight(addDays(sorted[sorted.length - 1], 1));
  if (hk) return readAppleSteps(dates, from, to);
  if (!hc || !(await init())) return {};
  // по каждому дню: приложение-источник → сумма шагов
  const byDay = new Map<string, Map<string, number>>();
  let pageToken: string | undefined;
  do {
    const page = await hc.readRecords('Steps', {
      timeRangeFilter: { operator: 'between', startTime: from.toISOString(), endTime: to.toISOString() },
      pageSize: 1000,
      pageToken,
    });
    for (const r of page.records) {
      if (r.metadata?.recordingMethod === MANUAL_ENTRY) continue;
      add(byDay, dayOf(new Date(r.startTime)), r.metadata?.dataOrigin ?? '?', r.count);
    }
    pageToken = page.pageToken || undefined;
  } while (pageToken);

  return pickBest(dates, byDay);
}

/**
 * Android: есть ли в Health Connect хоть какие-то шаги за последние 7 дней.
 * Нет — значит, Samsung Health (или другое приложение) ещё не передаёт туда шаги.
 */
export async function phoneHasStepsData(): Promise<boolean> {
  if (hk) return true; // на iPhone шаги пишет сам телефон
  if (!hc || !(await init())) return false;
  try {
    const now = new Date();
    const page = await hc.readRecords('Steps', {
      timeRangeFilter: { operator: 'between', startTime: new Date(now.getTime() - 7 * 86400000).toISOString(), endTime: now.toISOString() },
      pageSize: 1,
    });
    return page.records.length > 0;
  } catch {
    return false;
  }
}

/** Даты для досылки: сегодня и 6 предыдущих дней, но не раньше вступления в поток. */
export function syncDates(today: string, since?: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(today, -i)).filter((d) => !since || d >= since);
}
