/**
 * Фоновая досылка шагов из телефона: Android сам будит приложение примерно раз в полчаса–час
 * (точное время выбирает система, с учётом батареи). Берём шаги за сегодня и вчера и ставим в очередь отправки.
 * Задача объявляется при загрузке приложения — так требует Android, чтобы запускать её без открытого экрана.
 */
import { Platform } from 'react-native';

import { initSession } from '@/data/api';
import * as outbox from '@/data/outbox';
import { todayKey } from '@/lib/date';
import { PHONE_STEPS_SOURCE, phoneStepsBackgroundAllowed, phoneStepsWanted, readPhoneSteps, syncDates } from '@/lib/health-steps';

export const STEPS_TASK = 'kaktus-phone-steps';

/* eslint-disable @typescript-eslint/no-require-imports */
const NATIVE = Platform.OS === 'android' || Platform.OS === 'ios';
const BackgroundTask: typeof import('expo-background-task') | null = NATIVE ? require('expo-background-task') : null;
const TaskManager: typeof import('expo-task-manager') | null = NATIVE ? require('expo-task-manager') : null;
/* eslint-enable @typescript-eslint/no-require-imports */

if (TaskManager && BackgroundTask) {
  TaskManager.defineTask(STEPS_TASK, async () => {
    try {
      if (!(await phoneStepsWanted()) || !(await initSession())) return BackgroundTask.BackgroundTaskResult.Success;
      const days = await readPhoneSteps(syncDates(todayKey()).slice(0, 2));
      for (const [date, d] of Object.entries(days)) {
        if (!d.count) continue;
        await outbox.enqueue({
          key: `PUT /v1/me/steps/${date}`,
          method: 'PUT',
          path: `/v1/me/steps/${date}`,
          body: { count: d.count, source: PHONE_STEPS_SOURCE, origin: d.origin ?? undefined },
        });
      }
      await outbox.flush();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

/** Включить фоновую досылку (после того как участник подключил шаги). Повторный вызов безопасен. */
export async function enableStepsBackground() {
  if (!BackgroundTask) return;
  try {
    // Android без разрешения на чтение в фоне (сборка из Google Play) — фоновая задача бесполезна
    if (!(await phoneStepsBackgroundAllowed())) return;
    await BackgroundTask.registerTaskAsync(STEPS_TASK, { minimumInterval: 30 });
  } catch {
    // фоновые задачи запрещены на этом телефоне — шаги всё равно обновятся при открытии приложения
  }
}
