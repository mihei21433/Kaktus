/** Понятные названия источников шагов для команды. */
const APPS: Record<string, string> = {
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.google.android.apps.fitness': 'Google Fit',
  'com.google.android.apps.healthdata': 'Health Connect',
  'com.mi.health': 'Mi Fitness',
  'com.xiaomi.wearable': 'Mi Fitness',
  'com.xiaomi.hm.health': 'Zepp Life',
  'com.huami.watch.hmwatchmanager': 'Zepp',
  'com.huawei.health': 'Huawei Health',
  'com.fitbit.FitbitMobile': 'Fitbit',
  'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.samsung.android.wear.shealth': 'Samsung Health (часы)',
  'com.oplus.health.international': 'OPPO Health',
  'com.heytap.health.international': 'HeyTap Health',
  'com.withings.wiscale2': 'Withings',
  'com.ouraring.oura': 'Oura',
  'com.whoop.android': 'WHOOP',
  'com.strava': 'Strava',
};

export function stepsSourceLabel(source: string | null | undefined, origin: string | null | undefined): string | null {
  if (source === 'health_connect') return origin ? (APPS[origin] ?? origin) : 'телефон';
  // iPhone и Apple Watch пишут шаги от «Здоровья» (com.apple.health.…); сторонние — своим id
  if (source === 'apple_health') return !origin || origin.startsWith('com.apple.health') ? 'Apple Здоровье' : (APPS[origin] ?? origin);
  if (source === 'screenshot') return 'скриншот';
  if (source === 'manual') return 'вручную';
  return null;
}
