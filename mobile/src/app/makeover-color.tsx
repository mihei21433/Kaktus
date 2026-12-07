/**
 * Цветотип: тест с цветными рамками вокруг лица, как у стилиста с драпировками.
 * Тепло или холод → светлое или глубокое → один из трёх сезонов семейства. Фото для теста не отправляется на сервер.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { ACCENT, SeasonDetails, Swatches } from '@/components/makeover-ui';
import { LoadState } from '@/components/mod-ui';
import { errorText } from '@/data/analyses';
import { photoUri, pickPhoto, useMakeover } from '@/data/makeover';
import { useApp } from '@/data/store';
import { DEPTH_ROUNDS, type DrapeRound, FAMILY_LABEL, familyOf, SEASONS, type Season, seasonById, TEMPERATURE_ROUNDS } from '@/lib/makeover';
import { Button, Caption, Card, Header, Ionicons, LinkButton, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

type Step = { kind: 'temp' | 'depth'; round: number } | { kind: 'season' } | { kind: 'result'; season: Season };

export default function MakeoverColor() {
  const { showError } = useApp();
  const { data, error, loading, reload, actions } = useMakeover();
  const [testing, setTesting] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);

  if (!data) {
    return (
      <Screen header={<Header title="Цветотип" onBack={() => router.back()} />}>
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }

  const front = data.photos.find((p) => p.checkpoint === 1 && p.shot === 'front');
  const current = seasonById(data.season);

  const choose = async (from: 'camera' | 'library') => {
    try {
      const f = await pickPhoto(from);
      if (f === 'denied') showError('Нет доступа к камере. Разрешите его в настройках телефона или выберите фото из галереи.');
      else if (f) {
        setPhoto(f.uri);
        setTesting(true);
      }
    } catch (e) {
      showError(errorText(e, 'Не удалось открыть фото'));
    }
  };

  if (testing && photo) {
    return (
      <DrapeTest
        photo={photo}
        onCancel={() => setTesting(false)}
        onSave={async (s) => {
          try {
            await actions.setSeason(s.id);
            setTesting(false);
          } catch (e) {
            showError(errorText(e, 'Не удалось сохранить'));
          }
        }}
      />
    );
  }

  return (
    <Screen header={<Header title="Цветотип" onBack={() => router.back()} />}>
      {current ? <SeasonDetails season={current} confirmed={data.seasonConfirmed} /> : null}
      <Card style={{ gap: 10 }}>
        <Text style={font.title}>{current ? 'Пройти тест заново' : 'Тест с цветными рамками'}</Text>
        <Small color={colors.text}>
          Вокруг лица по очереди появляются цвета — как ткани у стилиста. Выбирайте, где лицо выглядит свежее: ровнее тон, мягче тени, ярче глаза. Семь
          вопросов, около трёх минут.
        </Small>
        <Small>Нужно фото анфас при дневном свете, без макияжа и фильтров. Фото для теста не отправляется на сервер.</Small>
        {front ? (
          <Button
            title="Пройти по фото точки А"
            variant="blue"
            onPress={() => {
              setPhoto(photoUri(front.url));
              setTesting(true);
            }}
          />
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="Сделать селфи" variant={front ? 'secondary' : 'blue'} small style={{ flex: 1 }} onPress={() => void choose('camera')} />
          <Button title="Из галереи" variant="secondary" small style={{ flex: 1 }} onPress={() => void choose('library')} />
        </View>
      </Card>
      <Small style={{ fontSize: 11 }}>
        Результат предварительный: на него влияют свет, камера и настройки экрана. Окончательно цветотип подтверждает тренер — на встрече или по фото точки А.
      </Small>
    </Screen>
  );
}

function DrapeTest({ photo, onCancel, onSave }: { photo: string; onCancel: () => void; onSave: (s: Season) => void }) {
  const [step, setStep] = useState<Step>({ kind: 'temp', round: 0 });
  const [warm, setWarm] = useState<boolean[]>([]);
  const [light, setLight] = useState<boolean[]>([]);
  const [pick, setPick] = useState<'a' | 'b'>('a');
  const [seasonIdx, setSeasonIdx] = useState(0);

  const majority = (xs: boolean[]) => xs.filter(Boolean).length * 2 > xs.length;
  const family = familyOf(majority(warm), majority(light));
  const options = SEASONS.filter((s) => s.family === family);
  const total = TEMPERATURE_ROUNDS.length + DEPTH_ROUNDS.length + 1;

  const answer = (choice: 'a' | 'b') => {
    if (step.kind === 'temp') {
      setWarm([...warm, choice === 'a']);
      setStep(step.round + 1 < TEMPERATURE_ROUNDS.length ? { kind: 'temp', round: step.round + 1 } : { kind: 'depth', round: 0 });
    } else if (step.kind === 'depth') {
      setLight([...light, choice === 'a']);
      setStep(step.round + 1 < DEPTH_ROUNDS.length ? { kind: 'depth', round: step.round + 1 } : { kind: 'season' });
    }
    setPick('a');
  };

  const back = () => {
    if (step.kind === 'temp' && step.round === 0) return onCancel();
    if (step.kind === 'temp') {
      setWarm(warm.slice(0, -1));
      return setStep({ kind: 'temp', round: step.round - 1 });
    }
    if (step.kind === 'depth' && step.round === 0) {
      setWarm(warm.slice(0, -1));
      return setStep({ kind: 'temp', round: TEMPERATURE_ROUNDS.length - 1 });
    }
    if (step.kind === 'depth') {
      setLight(light.slice(0, -1));
      return setStep({ kind: 'depth', round: step.round - 1 });
    }
    if (step.kind === 'season') {
      setLight(light.slice(0, -1));
      return setStep({ kind: 'depth', round: DEPTH_ROUNDS.length - 1 });
    }
    setStep({ kind: 'season' });
  };

  if (step.kind === 'result') {
    return (
      <Screen header={<Header title="Ваш цветотип" onBack={back} />}>
        <Frame photo={photo} color={step.season.signature} />
        <SeasonDetails season={step.season} confirmed={false} />
        <Button title="Сохранить" variant="blue" onPress={() => onSave(step.season)} />
        <LinkButton title="Пройти заново" color={ACCENT} onPress={() => (setWarm([]), setLight([]), setStep({ kind: 'temp', round: 0 }))} />
      </Screen>
    );
  }

  if (step.kind === 'season') {
    const s = options[seasonIdx];
    return (
      <Screen header={<Header title={`Вопрос ${total} из ${total}`} onBack={back} />}>
        <Small color={colors.text}>
          Ваше семейство — {FAMILY_LABEL[family]}. Переключайте три варианта и выберите, где лицо выглядит лучше всего.
        </Small>
        <Frame photo={photo} color={s.signature} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {options.map((o, i) => (
            <Pressable
              key={o.id}
              onPress={() => setSeasonIdx(i)}
              style={{ flex: 1, gap: 6, padding: 8, borderRadius: 12, borderWidth: 2, borderColor: i === seasonIdx ? ACCENT : colors.border, backgroundColor: colors.card }}>
              <View style={{ height: 24, borderRadius: 6, backgroundColor: o.signature }} />
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: '600', textAlign: 'center' }}>{o.name}</Text>
            </Pressable>
          ))}
        </View>
        <Swatches list={s.palette} size={22} />
        <Button title={`Выбрать: ${s.name}`} variant="blue" onPress={() => setStep({ kind: 'result', season: s })} />
      </Screen>
    );
  }

  const rounds = step.kind === 'temp' ? TEMPERATURE_ROUNDS : DEPTH_ROUNDS;
  const r: DrapeRound = rounds[step.round];
  const n = (step.kind === 'temp' ? 0 : TEMPERATURE_ROUNDS.length) + step.round + 1;
  const shown = r[pick];
  return (
    <Screen header={<Header title={`Вопрос ${n} из ${total}`} onBack={back} />}>
      <Caption>{step.kind === 'temp' ? 'Тёплые или холодные оттенки' : 'Светлые или глубокие оттенки'}</Caption>
      <Small color={colors.text}>Переключайте два цвета и выберите тот, при котором лицо выглядит свежее и спокойнее.</Small>
      <Frame photo={photo} color={shown.color} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {(['a', 'b'] as const).map((k) => (
          <Pressable
            key={k}
            onPress={() => setPick(k)}
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, borderWidth: 2, borderColor: pick === k ? ACCENT : colors.border, backgroundColor: colors.card }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: r[k].color }} />
            <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>{r[k].label}</Text>
          </Pressable>
        ))}
      </View>
      <Button title={`Лучше с цветом «${shown.label}»`} variant="blue" onPress={() => answer(pick)} />
    </Screen>
  );
}

/** Фото в круге на большой цветной рамке — как ткань под лицом. */
function Frame({ photo, color }: { photo: string; color: string }) {
  return (
    <View style={{ alignSelf: 'center', width: 300, height: 340, borderRadius: 28, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 210, height: 260, borderRadius: 105, overflow: 'hidden', backgroundColor: colors.cardAlt }}>
        <Image source={{ uri: photo }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      </View>
      <View style={{ position: 'absolute', bottom: 10, right: 12 }}>
        <Ionicons name="color-palette" size={16} color="rgba(255,255,255,0.6)" />
      </View>
    </View>
  );
}
