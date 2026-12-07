/**
 * Экран запуска: логотип Vector, пока приложение проверяет обновление «по воздуху».
 * Есть новая версия — скачиваем и перезапускаемся уже с ней; нет связи или долго — открываем текущую версию.
 * В браузере обновлений нет: логотип показывается, пока загружаются данные.
 */
import * as Updates from 'expo-updates';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Text, View } from 'react-native';

const LOGO = require('../../assets/images/vector-logo.png');
const ENABLED = Updates.isEnabled && Platform.OS !== 'web';
const MIN_SHOW_MS = 1200;
const CHECK_TIMEOUT_MS = 5000;
const DOWNLOAD_TIMEOUT_MS = 30000;

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

type Phase = 'checking' | 'downloading' | 'installing' | 'done';

/**
 * Проверка обновления при запуске. Возвращает ready = true, когда можно открывать приложение.
 * Если телефон уже сам проверяет или качает обновление (встроенная проверка при запуске),
 * логотип ждёт её окончания и сразу перезапускает приложение с новой версией — без кнопки «Перезапустить».
 */
export function useLaunchUpdate(): { ready: boolean; phase: Phase } {
  const [phase, setPhase] = useState<Phase>(ENABLED ? 'checking' : 'done');
  const [minShown, setMinShown] = useState(false);
  const [waitExpired, setWaitExpired] = useState(false);
  const { isUpdatePending, isChecking, isDownloading } = Updates.useUpdates();
  const started = useRef(false);
  const [opened, setOpened] = useState(!ENABLED);

  useEffect(() => {
    const t = setTimeout(() => setMinShown(true), MIN_SHOW_MS);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!ENABLED || started.current) return;
    started.current = true;
    (async () => {
      try {
        const check = await withTimeout(Updates.checkForUpdateAsync(), CHECK_TIMEOUT_MS);
        if (check?.isAvailable) {
          setPhase('downloading');
          const fetched = await withTimeout(Updates.fetchUpdateAsync(), DOWNLOAD_TIMEOUT_MS);
          if (fetched?.isNew) {
            setPhase('installing');
            await Updates.reloadAsync();
            return;
          }
        }
      } catch {
        // проверка уже идёт сама (встроенная) или нет связи — ниже дождёмся встроенной
      }
      setPhase('done');
    })();
  }, []);

  // Своя проверка закончилась, а встроенная ещё качает — ждём её, но не дольше DOWNLOAD_TIMEOUT_MS
  useEffect(() => {
    if (phase !== 'done' || !ENABLED) return;
    const t = setTimeout(() => setWaitExpired(true), DOWNLOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [phase]);
  const nativeBusy = ENABLED && (isChecking || isDownloading) && !waitExpired;

  // Пока виден логотип, скачанное обновление ставим сразу
  const autoInstall = ENABLED && isUpdatePending && !opened;
  useEffect(() => {
    // не удалось перезапуститься — открываем текущую версию, а не висим на логотипе
    if (autoInstall) Updates.reloadAsync().catch(() => setOpened(true));
  }, [autoInstall]);

  const ready = opened || (phase === 'done' && minShown && !nativeBusy && !autoInstall);
  // приложение открылось — дальше логотип не возвращается (обновление поставится при возвращении в приложение)
  if (ready && !opened) setOpened(true);
  const shown: Phase = autoInstall ? 'installing' : phase === 'done' && nativeBusy ? (isDownloading ? 'downloading' : 'checking') : phase;
  return { ready, phase: shown };
}

const TEXT: Record<Phase, string> = {
  checking: 'Проверяем обновления…',
  downloading: 'Загружаем обновление…',
  installing: 'Устанавливаем обновление…',
  done: '',
};

export function LaunchScreen({ phase }: { phase: Phase }) {
  return (
    <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
      <Image source={LOGO} resizeMode="contain" style={{ width: 144, height: 31 }} accessibilityLabel="Vector" />
      <View style={{ position: 'absolute', bottom: 64, alignItems: 'center', gap: 10, height: 50 }}>
        {phase !== 'done' ? (
          <>
            <ActivityIndicator color="#8A94A3" />
            <Text style={{ color: '#8A94A3', fontSize: 13 }}>{TEXT[phase]}</Text>
          </>
        ) : null}
      </View>
    </View>
  );
}
