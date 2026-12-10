/**
 * Примерка образа: новая причёска, макияж или груминг, стиль одежды — на своём фото, до визита к мастеру.
 * Сразу видно, что и кому уходит (OpenAI); первая отправка — после «Разрешить / Не разрешать», каждая — после подтверждения.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { AiDisclosureCard, AiPermissionDialog, AiSendDialog } from '@/components/ai-disclosure';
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
  const [asking, setAsking] = useState(false);
  const [confirming, setConfirming] = useState(false);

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

  // «Примерить»: без разрешения — сначала окно «Разрешить / Не разрешать», затем подтверждение отправки
  const ask = () => (data?.looksConsent ? setConfirming(true) : setAsking(true));
  const allow = async () => {
    setAsking(false);
    try {
      await actions.looksConsent();
      setConfirming(true);
    } catch (e) {
      showError(errorText(e, 'Не удалось сохранить'));
    }
  };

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

      {ready ? <AiDisclosureCard feature="looks" allowed={data.looksConsent} /> : null}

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

      {ready && hasFront && o ? (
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
              onPress={ask}
            />
            <Small style={{ fontSize: 11 }}>
              Можно ещё сегодня: {data.looksLeft} · всего за программу: {data.looksTotalLeft}
            </Small>
          </Card>

          {data.looksConsent && data.looks.length ? (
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

          {data.looksConsent ? (
            <LinkButton title="Отозвать разрешение и удалить примерки" color={colors.red} onPress={() => setWithdraw(true)} />
          ) : null}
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
      <AiPermissionDialog feature="looks" visible={asking} onAllow={() => void allow()} onDeny={() => setAsking(false)} />
      <AiSendDialog
        visible={confirming}
        count={1}
        onCancel={() => setConfirming(false)}
        onSend={() => {
          setConfirming(false);
          void tryOn();
        }}
      />
      <ConfirmDialog
        visible={withdraw}
        title="Отозвать разрешение?"
        message="Все картинки примерки удалятся, фото больше не будут отправляться в OpenAI — только после нового разрешения. Фото останутся в разделе «Фото»."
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
