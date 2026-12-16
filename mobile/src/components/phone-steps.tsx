/** Шаги из телефона: подключение (Android — Health Connect, iPhone — Apple Health / HealthKit) и состояние синхронизации. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';

import { useApp } from '@/data/store';
import { formatNumber, todayKey } from '@/lib/date';
import {
  connectPhoneSteps,
  openHealthConnectInStore,
  openHealthConnectSettings,
  PHONE_STEPS_IOS,
  phoneHasStepsData,
  phoneStepsStatus,
  type PhoneStepsStatus,
} from '@/lib/health-steps';
import { Button, Card, LinkButton, Small } from '@/ui';
import { colors, font } from '@/theme';

/** iPhone: заметная плашка «Apple Health» — Apple (2.5.1) требует явно показывать в интерфейсе, что приложение работает с HealthKit. */
export function AppleHealthBadge() {
  if (!PHONE_STEPS_IOS) return null;
  return (
    <Card style={{ gap: 6, borderColor: '#FF2D55' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ color: '#FF2D55', fontSize: 20 }}>♥</Text>
        <Text style={font.title}>Apple Health</Text>
      </View>
      <Small color={colors.text}>
        «Кактус» работает с Apple Health (HealthKit): с вашего разрешения читает только количество шагов, чтобы засчитать норматив цели «Здоровье» и
        рейтинг потока. Ничего не записывает в Apple Health, данные не используются для рекламы.
      </Small>
    </Card>
  );
}

/**
 * iPhone, демо-режим: шаги не отправляются (нет аккаунта), но подключение к Apple Health видно и работает —
 * кнопка запрашивает то же системное разрешение HealthKit, что и в аккаунте.
 */
export function DemoAppleHealthCard() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'ok' | 'denied' | null>(null);
  if (!PHONE_STEPS_IOS) return null;
  const connect = async () => {
    setBusy(true);
    try {
      setResult((await connectPhoneSteps()) ? 'ok' : 'denied');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card style={{ gap: 10 }}>
      <Text style={font.title}>Подключите шаги из Apple Health</Text>
      <Small color={colors.text}>
        В программе шаги приходят сами из Apple Health (приложение «Здоровье») — с iPhone и Apple Watch. Приложение просит доступ только к шагам.
      </Small>
      <Button title={busy ? 'Подключаем…' : 'Подключить Apple Health'} disabled={busy} onPress={connect} />
      {result === 'ok' ? (
        <Small style={{ fontSize: 12 }} color={colors.green}>
          Доступ к Apple Health запрошен. В демо-режиме шаги не отправляются — после входа в программу они будут приходить сами.
        </Small>
      ) : null}
      {result === 'denied' ? (
        <Small style={{ fontSize: 12 }} color={colors.orange}>
          Доступ не выдан. Его можно включить в Apple Health (приложение «Здоровье») → профиль → «Приложения» → «Кактус».
        </Small>
      ) : null}
      <LinkButton title="Открыть Apple Health" color={colors.blue} onPress={openHealthConnectSettings} />
    </Card>
  );
}

export function PhoneStepsCard() {
  const { state, actions } = useApp();
  const [status, setStatus] = useState<PhoneStepsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  // Android: Кактус подключён, но в Health Connect нет ни одного шага — Samsung Health ещё не передаёт их
  const [noData, setNoData] = useState(false);
  const today = todayKey();
  const steps = state.steps[today];
  const source = state.stepsSource?.[today];

  const check = useCallback(() => {
    void phoneStepsStatus().then(async (st) => {
      setStatus(st);
      if (st !== 'connected' || PHONE_STEPS_IOS) return setNoData(false);
      const has = await phoneHasStepsData();
      setNoData(!has);
      if (has) await actions.syncPhoneSteps();
    });
  }, [actions]);
  useFocusEffect(check);
  // вернулись из настроек Health Connect / Samsung Health — проверяем сразу
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  const connect = async () => {
    setBusy(true);
    try {
      const ok = await connectPhoneSteps();
      setDenied(!ok);
      if (ok) await actions.syncPhoneSteps();
      check();
    } finally {
      setBusy(false);
    }
  };
  const update = async () => {
    setBusy(true);
    try {
      await actions.syncPhoneSteps();
    } finally {
      setBusy(false);
    }
  };

  if (!status) return null;

  if (status === 'needs_install' || status === 'needs_update') {
    return (
      <Card style={{ gap: 10 }}>
        <Text style={font.title}>Нужно приложение Health Connect</Text>
        <Small color={colors.text}>
          Шаги берутся из телефона через Health Connect от Google — туда их передают Samsung Health, Google Fit, Mi Fitness и браслеты.
          {status === 'needs_update' ? ' Обновите его в Google Play.' : ' Установите его из Google Play, затем вернитесь сюда.'}
        </Small>
        <Button title={status === 'needs_update' ? 'Обновить Health Connect' : 'Установить Health Connect'} onPress={openHealthConnectInStore} />
      </Card>
    );
  }

  if (status === 'not_connected') {
    return (
      <Card style={{ gap: 10 }}>
        <Text style={font.title}>Подключите шаги из телефона</Text>
        <Small color={colors.text}>
          {PHONE_STEPS_IOS
            ? 'Шаги будут приходить сами из Apple Health (приложение «Здоровье») — с iPhone и Apple Watch, вводить их не нужно. Приложение просит доступ только к шагам.'
            : 'Шаги будут приходить сами из Samsung Health, Google Fit, Mi Fitness или браслета — вводить их не нужно. Приложение просит доступ только к шагам.'}
        </Small>
        <Button title={busy ? 'Подключаем…' : 'Подключить шаги'} disabled={busy} onPress={connect} />
        {denied ? (
          <>
            <Small style={{ fontSize: 12 }} color={colors.orange}>
              {PHONE_STEPS_IOS
                ? 'Доступ не выдан. Откройте Apple Health (приложение «Здоровье») → профиль → «Приложения» → «Кактус» и включите «Шаги».'
                : 'Доступ не выдан. Откройте настройки Health Connect → «Приложения» → «Кактус» и разрешите «Шаги».'}
            </Small>
            <LinkButton title={PHONE_STEPS_IOS ? 'Открыть Apple Health' : 'Открыть настройки Health Connect'} color={colors.blue} onPress={openHealthConnectSettings} />
          </>
        ) : null}
      </Card>
    );
  }

  if (noData) {
    return (
      <Card style={{ gap: 10 }}>
        <Small style={{ fontSize: 12 }} color={colors.green}>
          ✓ Шаг 1 из 2: «Кактус» подключён
        </Small>
        <Text style={font.title}>Шаг 2: разрешите Samsung Health передавать шаги</Text>
        <Small color={colors.text}>
          Шагов в телефоне пока не видно — значит, Samsung Health ещё не отдаёт их в Health Connect. Это одна галочка:
        </Small>
        <Small color={colors.text}>
          1. Нажмите кнопку ниже — откроется Health Connect.{'\n'}2. «Разрешения приложений» → «Samsung Health».{'\n'}3. Включите «Шаги» (или «Разрешить
          все») и вернитесь сюда — проверим сами.
        </Small>
        <Button title="Открыть Health Connect" onPress={openHealthConnectSettings} />
        <Small style={{ fontSize: 12 }}>
          Не нашли Samsung Health в списке? Откройте Samsung Health → ≡ (или ⋮) → Настройки → Health Connect и разрешите шаги. Если у вас Google Fit, Mi
          Fitness или браслет — включите шаги для него точно так же.
        </Small>
        <LinkButton title={busy ? 'Проверяем…' : 'Я разрешил — проверить'} onPress={check} />
      </Card>
    );
  }

  // подключено
  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <View>
          <Small style={{ fontSize: 12 }}>Сегодня</Small>
          <Text style={[font.h1, { fontSize: 30 }]}>{formatNumber(steps ?? 0)}</Text>
        </View>
        <Small style={{ fontSize: 12 }} color={colors.green}>
          ● {PHONE_STEPS_IOS ? 'из Apple Health' : 'из телефона'}{source && source !== 'телефон' && source !== 'Apple Health' ? ` · ${source}` : ''}
        </Small>
      </View>
      <Small style={{ fontSize: 12 }}>
        Шаги обновляются сами: при открытии приложения и в фоне. За прошлые дни итог досылается автоматически — до 7 дней назад. Шаги, введённые вручную в
        других приложениях, не учитываются.
      </Small>
      <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
        <LinkButton title={busy ? 'Обновляем…' : 'Обновить сейчас'} onPress={update} />
        <LinkButton title={PHONE_STEPS_IOS ? 'Открыть Apple Health' : 'Настройки Health Connect'} color={colors.blue} onPress={openHealthConnectSettings} />
      </View>
      {!steps ? (
        <Small style={{ fontSize: 12 }} color={colors.orange}>
          {PHONE_STEPS_IOS
            ? 'Шагов за сегодня пока нет. Проверьте доступ: Apple Health (приложение «Здоровье») → профиль → «Приложения» → «Кактус» — должны быть включены «Шаги».'
            : 'Шагов за сегодня пока нет. Если вы ходите с Samsung Health: Samsung Health → Настройки → Health Connect — включите передачу шагов.'}
        </Small>
      ) : null}
    </Card>
  );
}
