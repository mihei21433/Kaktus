/**
 * Обновления «по воздуху» (EAS Update). При запуске их ставит экран с логотипом (launch-screen).
 * Если новая версия скачалась, пока приложение было открыто или свёрнуто, — она ставится сама,
 * когда человек возвращается в приложение из фона (никогда посреди работы). Кнопки «Перезапустить» нет.
 * В Expo Go и браузере обновления выключены.
 */
import * as Updates from 'expo-updates';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { formatDayMonth, formatTime, dateKey } from '@/lib/date';
import { RowLink } from '@/ui';

/** Обновления по воздуху есть только в установленном приложении (не в браузере и не в Expo Go). */
const ENABLED = Updates.isEnabled && Platform.OS !== 'web';

/** Проверять обновление при возвращении в приложение не чаще, чем раз в 30 минут. */
const RESUME_CHECK_MS = 30 * 60 * 1000;

/** Ставит скачанное обновление при возвращении в приложение из фона; заодно в фоне подкачивает новое. */
export function UpdateOnResume() {
  const { isUpdatePending } = Updates.useUpdates();
  const pending = useRef(isUpdatePending);
  const lastCheck = useRef(0);
  useEffect(() => {
    pending.current = isUpdatePending;
  }, [isUpdatePending]);

  useEffect(() => {
    if (!ENABLED) return;
    lastCheck.current = Date.now();
    let prev = AppState.currentState;
    const sub = AppState.addEventListener('change', (next) => {
      const resumed = prev === 'background' && next === 'active';
      prev = next;
      if (!resumed) return;
      if (pending.current) {
        Updates.reloadAsync().catch(() => {});
        return;
      }
      if (Date.now() - lastCheck.current < RESUME_CHECK_MS) return;
      lastCheck.current = Date.now();
      // скачается в фоне и поставится при следующем возвращении
      Updates.checkForUpdateAsync()
        .then((r) => (r.isAvailable ? Updates.fetchUpdateAsync() : null))
        .catch(() => {});
    });
    return () => sub.remove();
  }, []);
  return null;
}

/** Строка «Версия приложения» в профиле: дата текущей версии и ручная проверка обновлений. */
export function AppVersionRow() {
  const [status, setStatus] = useState<string | null>(null);
  const version = !ENABLED
    ? 'режим разработки'
    : Updates.isEmbeddedLaunch || !Updates.createdAt
      ? 'из установленного APK'
      : `обновление от ${formatDayMonth(dateKey(Updates.createdAt))}, ${formatTime(Updates.createdAt.toISOString())}`;

  const check = async () => {
    if (!ENABLED) return setStatus('Обновления работают только в установленном приложении');
    try {
      setStatus('Проверяем…');
      const r = await Updates.checkForUpdateAsync();
      if (!r.isAvailable) return setStatus('У вас последняя версия');
      setStatus('Скачиваем обновление…');
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch {
      setStatus('Не удалось проверить — нет связи');
    }
  };

  return <RowLink title="Версия приложения" subtitle={status ?? version} value="проверить" onPress={check} />;
}
