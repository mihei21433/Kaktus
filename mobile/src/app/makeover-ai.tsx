/**
 * ИИ-разбор образа по фото Make Over. Сразу видно, что и кому уходит (OpenAI); первая отправка — после окна
 * «Разрешить / Не разрешать», каждая следующая — после подтверждения. Разбор идёт в фоне, результат с рекомендациями.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { AiDisclosureCard, AiPermissionDialog, AiSendDialog } from '@/components/ai-disclosure';
import { LookResultView } from '@/components/makeover-ai-result';
import { ACCENT } from '@/components/makeover-ui';
import { LoadState } from '@/components/mod-ui';
import { errorText } from '@/data/analyses';
import { useMakeover } from '@/data/makeover';
import { useApp } from '@/data/store';
import { Button, Card, ConfirmDialog, Header, LinkButton, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function MakeoverAi() {
  const { showError } = useApp();
  const { data, error, loading, reload, actions, demo } = useMakeover();
  const [starting, setStarting] = useState(false);
  const [withdraw, setWithdraw] = useState(false);
  const [asking, setAsking] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const start = async () => {
    setStarting(true);
    try {
      await actions.runAi();
    } catch (e) {
      showError(errorText(e, 'Не удалось запустить разбор'));
    } finally {
      setStarting(false);
    }
  };

  const hasFront = !!data?.photos.some((p) => p.shot === 'front');
  const shots = new Set(data?.photos.map((p) => p.shot)).size;
  const pending = data?.aiRun?.status === 'pending';
  const live = !!data && !demo && data.aiAvailable;

  // «Сделать разбор»: без разрешения — сначала окно «Разрешить / Не разрешать», затем подтверждение отправки
  const ask = () => (data?.aiConsent ? setConfirming(true) : setAsking(true));
  const allow = async () => {
    setAsking(false);
    try {
      await actions.aiConsent();
      setConfirming(true);
    } catch (e) {
      showError(errorText(e, 'Не удалось сохранить'));
    }
  };

  return (
    <Screen header={<Header title="ИИ-разбор образа" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}

      {data && (demo || !data.aiAvailable) ? (
        <Card style={{ gap: 8 }}>
          <Text style={font.title}>ИИ-разбор пока недоступен</Text>
          <Small color={colors.text}>
            {demo
              ? 'В демо-режиме фото не покидают телефон, поэтому разбор не запускается. Войдите в программу, чтобы попробовать.'
              : 'Сервис ещё не подключён. Пока пройдите тест цветотипа — тренер подтвердит результат.'}
          </Small>
        </Card>
      ) : null}

      {data && live ? <AiDisclosureCard feature="ai" allowed={data.aiConsent} /> : null}

      {data && live && !hasFront ? (
        <Card style={{ gap: 10 }}>
          <Text style={font.title}>Нужно фото анфас</Text>
          <Small color={colors.text}>
            ИИ разбирает образ по вашим фото Make Over: анфас обязательно, профиль и полный рост — для точности. Снимайте при дневном свете, без фильтров и
            макияжа.
          </Small>
          <Button title="К фото" variant="blue" onPress={() => router.push('/makeover-photos')} />
        </Card>
      ) : null}

      {data && live && hasFront ? (
        <>
          {pending ? <PendingCard /> : null}
          {data.aiConsent && data.ai ? <LookResultView result={data.ai.result} createdAt={data.ai.createdAt} /> : null}
          {pending ? null : (
            <Card style={{ gap: 10 }}>
              <Text style={font.title}>{data.aiConsent && data.ai ? 'Новый разбор' : 'Разобрать мой образ'}</Text>
              <Small style={{ fontSize: 12 }}>
                {data.aiConsent && data.ai
                  ? 'Переснимите фото после изменений и запустите разбор снова — ИИ возьмёт самые свежие кадры.'
                  : 'ИИ определит цветотип, подскажет стрижку и оттенки, уход, стиль и первые шаги на 14 дней.'}
              </Small>
              {data.aiRun?.status === 'failed' ? <Small style={{ color: colors.red }}>Прошлый разбор не удался: {data.aiRun.error}</Small> : null}
              <Button
                title={starting ? 'Запускаем…' : data.aiLeft ? 'Сделать разбор' : 'На сегодня разборы закончились'}
                variant="blue"
                disabled={starting || !data.aiLeft}
                onPress={ask}
              />
              <Small style={{ fontSize: 11 }}>Осталось разборов на сутки: {data.aiLeft}</Small>
            </Card>
          )}

          {data.aiConsent ? (
            <LinkButton title="Отозвать разрешение и удалить разборы" color={colors.red} onPress={() => setWithdraw(true)} />
          ) : null}
        </>
      ) : null}

      <AiPermissionDialog feature="ai" visible={asking} onAllow={() => void allow()} onDeny={() => setAsking(false)} />
      <AiSendDialog
        visible={confirming}
        count={Math.max(shots, 1)}
        onCancel={() => setConfirming(false)}
        onSend={() => {
          setConfirming(false);
          void start();
        }}
      />
      <ConfirmDialog
        visible={withdraw}
        title="Отозвать разрешение?"
        message="Все ИИ-разборы будут удалены, фото больше не будут отправляться в OpenAI — только после нового разрешения. Фото останутся в разделе «Фото»."
        confirmLabel="Отозвать"
        onCancel={() => setWithdraw(false)}
        onConfirm={() => {
          setWithdraw(false);
          actions.aiWithdraw().catch((e) => showError(errorText(e, 'Не удалось отозвать')));
        }}
      />
    </Screen>
  );
}

function PendingCard() {
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <ActivityIndicator color={ACCENT} />
      <View style={{ flex: 1 }}>
        <Text style={font.title}>Разбираем образ…</Text>
        <Small style={{ fontSize: 12 }}>Обычно 1–2 минуты. Можно выйти с экрана — результат сохранится.</Small>
      </View>
    </Card>
  );
}
