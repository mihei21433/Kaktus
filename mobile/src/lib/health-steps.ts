/**
 * Шаги из телефона через Health Connect (Android): туда пишут Samsung Health, Google Fit, Mi Fitness, Zepp,
 * Huawei Health, Garmin и большинство браслетов. Участник один раз даёт разрешение — только на шаги.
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
// Модуль есть только в приложении для Android; в браузере его не загружаем
// eslint-disable-next-line @typescript-eslint/no-require-imports
const hc: HC | null = Platform.OS === 'android' ? require('react-native-health-connect') : null;

export const PHONE_STEPS_SUPPORTED = !!hc;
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
export const openHealthConnectSettings = () => hc?.openHealthConnectSettings();

/** Запросить разрешение: шаги и (если телефон поддерживает) чтение шагов в фоне. */
export async function connectPhoneSteps(): Promise<boolean> {
  if (!hc || !(await init())) return false;
  try {
    const granted = await hc.requestPermission([
      { accessType: 'read', recordType: 'Steps' },
      { accessType: 'read', recordType: 'BackgroundAccessPermission' },
    ]);
    const ok = granted.some((p) => p.recordType === 'Steps');
    if (ok) await AsyncStorage.setItem(CONNECTED_KEY, '1');
    return ok;
  } catch {
    return false;
  }
}

/** Участник подключал шаги на этом телефоне (быстрая проверка без обращения к Health Connect). */
export async function phoneStepsWanted(): Promise<boolean> {
  if (!hc) return false;
  return (await AsyncStorage.getItem(CONNECTED_KEY).catch(() => null)) === '1';
}

const localMidnight = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
};

/** Шаги по дням (даты — местные, ГГГГ-ММ-ДД). */
export async function readPhoneSteps(dates: string[]): Promise<Record<string, DaySteps>> {
  if (!hc || !dates.length || !(await init())) return {};
  const sorted = [...dates].sort();
  const from = localMidnight(sorted[0]);
  const to = localMidnight(addDays(sorted[sorted.length - 1], 1));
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
      const start = new Date(r.startTime);
      const day = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
      const origin = r.metadata?.dataOrigin ?? '?';
      const m = byDay.get(day) ?? byDay.set(day, new Map()).get(day)!;
      m.set(origin, (m.get(origin) ?? 0) + r.count);
    }
    pageToken = page.pageToken || undefined;
  } while (pageToken);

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

/** Даты для досылки: сегодня и 6 предыдущих дней, но не раньше вступления в поток. */
export function syncDates(today: string, since?: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(today, -i)).filter((d) => !since || d >= since);
}
