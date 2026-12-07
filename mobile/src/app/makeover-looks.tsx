/** Примерка образа: новая причёска, макияж или груминг, стиль одежды — на своём фото, до визита к мастеру. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { LookGrid } from '@/components/makeover-looks-ui';
import { ACCENT } from '@/components/makeover-ui';
import { LoadState } from '@/components/mod-ui';
import { errorText } from '@/data/analyses';
import { type Look, type LookKind, type TryOn, useMakeover } from '@/data/makeover';
import { useApp } from '@/data/store';
import { STYLE_DIRECTIONS } from '@/lib/makeover';
import { Button, Caption, Card, Chip, ConfirmDialog, Header, LinkButton, Screen, Segmented, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function MakeoverLooks() {
  const { showError } = useApp();
  const { data, error, loading, reload, actions, demo } = useMakeover();
  const [kind, setKind] = useState<LookKind>('hair');
  const [cut, setCut] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [face, setFace] = useState<string | null>(null);
  const [style, setStyle] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState<Look | null>(null);
  const [withdraw, setWithdraw] = useState(false);

  const hasFront = !!data?.photos.some((p) => p.shot === 'front');
  const hasFull = !!data?.photos.some((p) => p.shot === 'full');
  const o = data?.lookOptions;
  const male = o?.sex === 'male';
  const ai = (x: string) => (o?.fromAi.includes(x) ? `★ ${x}` : x);

  const body: TryOn | null =
    kind === 'hair' ? (cut ? { kind, cut, color: color ?? 'Свой цвет' } : null) : kind === 'face' ? (face ? { kind, face } : null) : style ? { kind, style } : null;
  const needFull = kind === 'style' && !hasFull;

  const tryOn = async () => {
    if (!body) return;
    setBusy(true);
    try {
      await actions.tryOn(body);
    } catch (e) {
      showError(errorText(e, 'Не удалось начать примерку'));
    } finally {
      setBusy(false);
    }
  };

  const ready = data && !demo && data.looksAvailable;

  return (
    <Screen header={<Header title="Примерка образа" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}

      {data && !ready ? (
        <Card style={{ gap: 8 }}>
          <Text style={font.title}>Примерка пока недоступна</Text>
          <Small color={colors.text}>
            {demo
              ? 'В демо-режиме фото не покидают телефон, поэтому примерка не запускается. Войдите в программу, чтобы попробовать.'
              : 'Сервис ещё не подключён. Пока соберите мудборд и обсудите образ с тренером.'}
          </Small>
        </Card>
      ) : null}

      {ready && !hasFront ? (
        <Card style={{ gap: 10 }}>
          <Text style={font.title}>Нужно фото анфас</Text>
          <Small color={colors.text}>
            Примерка делается на ваших фото Make Over: анфас — для причёски и {male ? 'груминга' : 'макияжа'}, полный рост — для стиля. Снимайте при дневном
            свете, без фильтров.
          </Small>
          <Button title="К фото" variant="blue" onPress={() => router.push('/makeover-photos')} />
        </Card>
      ) : null}

      {ready && hasFront && !data.looksConsent ? (
        <Card style={{ gap: 10 }}>
          <Text style={font.title}>Согласие на передачу фото в сервис генерации</Text>
          <Small color={colors.text}>
            Для примерки ваше последнее фото Make Over (анфас или в полный рост) и выбранный вариант передаются в сервис генерации изображений GPT Image
            компании OpenAI (США). Имя, телефон и другие данные не передаются.
          </Small>
          <Small>
            Готовые картинки хранятся в программе, их видите вы и команда программы — как и фото. Согласие можно отозвать: все картинки удалятся.
          </Small>
          <Small>
            Примерка меняет только причёску, {male ? 'бороду и груминг' : 'макияж'} или одежду. Лицо и фигуру ИИ не «улучшает». Это подсказка: настоящий
            результат у мастера может отличаться.
          </Small>
          <Button
            title="Согласен(на), продолжить"
            variant="blue"
            onPress={() => actions.looksConsent().catch((e) => showError(errorText(e, 'Не удалось сохранить')))}
          />
        </Card>
      ) : null}

      {ready && hasFront && data.looksConsent && o ? (
        <>
          <Card style={{ gap: 12 }}>
            <Segmented
              options={[
                { value: 'hair', label: 'Причёска' },
                { value: 'face', label: male ? 'Груминг' : 'Макияж' },
                { value: 'style', label: 'Стиль' },
              ]}
              value={kind}
              onChange={setKind}
            />
            {o.fromAi.length ? <Small style={{ fontSize: 11 }}>★ — подсказки вашего ИИ-разбора</Small> : null}

            {kind === 'hair' ? (
              <>
                <Caption>Стрижка</Caption>
                <ChipList items={o.cuts} value={cut} onChange={setCut} label={ai} />
                <Caption>Цвет</Caption>
                <ChipList items={o.colors} value={color ?? 'Свой цвет'} onChange={setColor} label={ai} />
              </>
            ) : null}
            {kind === 'face' ? <ChipList items={o.face} value={face} onChange={setFace} label={ai} /> : null}
            {kind === 'style' ? (
              <>
                <ChipList items={o.styles} value={style} onChange={setStyle} label={(s) => ai(s).replace(s, STYLE_DIRECTIONS[s]?.name ?? s)} />
                {style && STYLE_DIRECTIONS[style] ? <Small style={{ fontSize: 12 }}>{STYLE_DIRECTIONS[style].about}</Small> : null}
                {needFull ? (
                  <Small style={{ color: colors.orange }}>Для стиля нужно фото в полный рост — загрузите его в разделе «Фото».</Small>
                ) : null}
              </>
            ) : null}

            <Button
              title={busy ? 'Отправляем…' : data.looksLeft ? 'Примерить' : data.looksTotalLeft ? 'На сегодня примерки закончились' : 'Примерки программы закончились'}
              variant="blue"
              disabled={!body || busy || needFull || !data.looksLeft}
              onPress={() => void tryOn()}
            />
            <Small style={{ fontSize: 11 }}>
              Можно ещё сегодня: {data.looksLeft} · всего за программу: {data.looksTotalLeft}
            </Small>
          </Card>

          {data.looks.length ? (
            <>
              <Caption>Мои примерки</Caption>
              <Small style={{ fontSize: 12 }}>Нажмите на картинку, чтобы сравнить «до» и «после». Звёздочка — «мой выбор»: его первым увидит тренер.</Small>
              <LookGrid
                looks={data.looks}
                photos={data.photos}
                onChoose={(l) => void actions.chooseLook(l.id, !l.chosen).catch((e) => showError(errorText(e, 'Не удалось сохранить')))}
                onRemove={setRemove}
              />
            </>
          ) : null}

          <LinkButton title="Отозвать согласие и удалить примерки" color={colors.red} onPress={() => setWithdraw(true)} />
        </>
      ) : null}

      <ConfirmDialog
        visible={!!remove}
        title="Удалить картинку?"
        message={remove ? remove.label : ''}
        confirmLabel="Удалить"
        onCancel={() => setRemove(null)}
        onConfirm={() => {
          const l = remove;
          setRemove(null);
          if (l) actions.removeLook(l.id).catch((e) => showError(errorText(e, 'Не удалось удалить')));
        }}
      />
      <ConfirmDialog
        visible={withdraw}
        title="Отозвать согласие?"
        message="Все картинки примерки удалятся, новые — только после нового согласия. Фото останутся в разделе «Фото»."
        confirmLabel="Отозвать"
        onCancel={() => setWithdraw(false)}
        onConfirm={() => {
          setWithdraw(false);
          actions.looksWithdraw().catch((e) => showError(errorText(e, 'Не удалось отозвать')));
        }}
      />
    </Screen>
  );
}

function ChipList({ items, value, onChange, label }: { items: string[]; value: string | null; onChange: (v: string) => void; label: (v: string) => string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {items.map((x) => (
        <Chip key={x} label={label(x)} color={ACCENT} selected={value === x} onPress={() => onChange(x)} />
      ))}
    </View>
  );
}
