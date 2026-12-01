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

/** Проверка обновления при запуске. Возвращает true, когда можно открывать приложение. */
export function useLaunchUpdate(): { ready: boolean; phase: Phase } {
  const [phase, setPhase] = useState<Phase>(ENABLED ? 'checking' : 'done');
  const [minShown, setMinShown] = useState(false);
  const { isUpdatePending } = Updates.useUpdates();
  const started = useRef(false);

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
        // нет связи или проверка уже идёт сама — откроем текущую версию, обновление подтянется в фоне
      }
      setPhase('done');
    })();
  }, []);

  // Обновление скачалось само (автоматическая проверка при запуске), пока виден логотип, — сразу ставим его
  const autoInstall = ENABLED && isUpdatePending && phase !== 'done';
  useEffect(() => {
    if (autoInstall) Updates.reloadAsync().catch(() => {});
  }, [autoInstall]);

  return { ready: phase === 'done' && minShown, phase: autoInstall ? 'installing' : phase };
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
      <Image source={LOGO} resizeMode="contain" style={{ width: '72%', maxWidth: 360, aspectRatio: 1200 / 256 }} accessibilityLabel="Vector" />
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
