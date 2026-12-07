/** ИИ-разбор образа по фото Make Over: отдельное согласие, запуск в фоне, результат с рекомендациями. */
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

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
  const pending = data?.aiRun?.status === 'pending';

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

      {data && !demo && data.aiAvailable && !hasFront ? (
        <Card style={{ gap: 10 }}>
          <Text style={font.title}>Нужно фото анфас</Text>
          <Small color={colors.text}>
            ИИ разбирает образ по вашим фото Make Over: анфас обязательно, профиль и полный рост — для точности. Снимайте при дневном свете, без фильтров и
            макияжа.
          </Small>
          <Button title="К фото" variant="blue" onPress={() => router.push('/makeover-photos')} />
        </Card>
      ) : null}

      {data && !demo && data.aiAvailable && hasFront && !data.aiConsent ? (
        <Card style={{ gap: 10 }}>
          <Text style={font.title}>Согласие на передачу фото в сервис ИИ</Text>
          <Small color={colors.text}>
            Для разбора последние фото Make Over (анфас, профиль, полный рост) и ваш пол передаются в сервис искусственного интеллекта Claude компании Anthropic
            (США). Имя, телефон и другие данные не передаются.
          </Small>
          <Small>
            По условиям сервиса фото не используются для обучения моделей. Результат разбора хранится в программе, его видите вы и команда программы. Согласие
            можно отозвать — разборы удалятся.
          </Small>
          <Small>
            Разбор — подсказка, а не диагноз: ИИ не оценивает внешность, вес и фигуру и не даёт медицинских советов. Окончательные решения — с тренером.
          </Small>
          <Button
            title="Согласен(на), продолжить"
            variant="blue"
            onPress={() => actions.aiConsent().catch((e) => showError(errorText(e, 'Не удалось сохранить')))}
          />
        </Card>
      ) : null}

      {data && !demo && data.aiAvailable && hasFront && data.aiConsent ? (
        <>
          {pending ? <PendingCard /> : null}
          {data.ai ? <LookResultView result={data.ai.result} createdAt={data.ai.createdAt} /> : null}
          {pending ? null : (
            <Card style={{ gap: 10 }}>
              <Text style={font.title}>{data.ai ? 'Новый разбор' : 'Разобрать мой образ'}</Text>
              <Small style={{ fontSize: 12 }}>
                {data.ai
                  ? 'Переснимите фото после изменений и запустите разбор снова — ИИ возьмёт самые свежие кадры.'
                  : 'ИИ определит цветотип, подскажет стрижку и оттенки, уход, стиль и первые шаги на 14 дней.'}
              </Small>
              {data.aiRun?.status === 'failed' ? <Small style={{ color: colors.red }}>Прошлый разбор не удался: {data.aiRun.error}</Small> : null}
              <Button
                title={starting ? 'Запускаем…' : data.aiLeft ? 'Сделать разбор' : 'На сегодня разборы закончились'}
                variant="blue"
                disabled={starting || !data.aiLeft}
                onPress={() => void start()}
              />
              <Small style={{ fontSize: 11 }}>Осталось разборов на сутки: {data.aiLeft}</Small>
            </Card>
          )}

          <LinkButton title="Отозвать согласие и удалить разборы" color={colors.red} onPress={() => setWithdraw(true)} />
        </>
      ) : null}

      <ConfirmDialog
        visible={withdraw}
        title="Отозвать согласие?"
        message="Все ИИ-разборы будут удалены, новые — только после нового согласия. Фото останутся в разделе «Фото»."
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
