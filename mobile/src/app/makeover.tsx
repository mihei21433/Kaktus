/** Make Over: трансформация образа — план WOW 14, фото «до и после», цветотип, индекс образа, подборка уроков. */
import { router } from 'expo-router';
import { Linking, Text, View } from 'react-native';

import { ACCENT, BeautyIndexCard, Swatches, checkpointTitle } from '@/components/makeover-ui';
import { LoadState } from '@/components/mod-ui';
import { isDone, planCount, useMakeover } from '@/data/makeover';
import { errorText } from '@/data/analyses';
import { useApp } from '@/data/store';
import { formatDayMonth } from '@/lib/date';
import { AREAS, CHECKPOINTS, LEVELS, RESOURCES, SHOTS, seasonById } from '@/lib/makeover';
import { Caption, Card, Checkbox, Header, Ionicons, LinkButton, ProgressBar, RowLink, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function MakeOverScreen() {
  const { showError } = useApp();
  const { data, error, loading, reload, actions, demo } = useMakeover();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/home'));

  const toggle = (day: number, item: number, v: boolean) => actions.setDone(day, item, v).catch((e) => showError(errorText(e, 'Не удалось отметить')));

  return (
    <Screen header={<Header title="Make Over" onBack={back} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Card background="#0F1B2B" borderColor="#1E3A5C" style={{ gap: 10 }}>
            <Text style={{ color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }}>REINVENT YOURSELF</Text>
            <Text style={font.h2}>
              {data.day === null ? 'Старт Make Over' : data.day <= 14 ? `WOW 14 · день ${data.day}` : `День ${data.day} трансформации`}
            </Text>
            <Small style={{ fontSize: 12 }}>
              {data.start
                ? data.day === null
                  ? `Старт ${formatDayMonth(data.start)}. Уже сейчас можно снять точку А и пройти тест цветотипа.`
                  : `Старт был ${formatDayMonth(data.start)}. Сейчас этап «${checkpointTitle(data.checkpoint)}».`
                : 'Тренер ещё не назначил дату старта. Начните с точки А: фото и тест цветотипа.'}
            </Small>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {CHECKPOINTS.map((c) => {
                const reached = data.day !== null && data.day >= c;
                return (
                  <View key={c} style={{ flex: 1, gap: 4 }}>
                    <View style={{ height: 4, borderRadius: 2, backgroundColor: reached ? ACCENT : colors.border }} />
                    <Small style={{ fontSize: 10, textAlign: 'center', color: reached ? colors.text : colors.textMuted }}>{c}</Small>
                  </View>
                );
              })}
            </View>
          </Card>

          {demo ? (
            <Small style={{ fontSize: 12 }}>Демо-режим: отметки и фото остаются только на этом телефоне и пропадут после выхода из демо.</Small>
          ) : null}

          <TodayPlan data={data} onToggle={toggle} />

          <Caption>Мой образ</Caption>
          <PhotosCard data={data} />
          <ColorCard data={data} />
          <AiCard data={data} />
          <LooksCard data={data} />
          <BeautyIndexCard index={data.index} />
          {data.index ? (
            <Card style={{ gap: 6 }}>
              {AREAS.map((a) => {
                const m = data.marks.find((x) => x.area === a.id && x.checkpoint === data.index!.checkpoint);
                return (
                  <View key={a.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Small color={colors.text}>{a.label}</Small>
                    <Small style={{ color: m ? [colors.textMuted, colors.orange, colors.green][m.level] : colors.textMuted }}>{m ? LEVELS[m.level] : '—'}</Small>
                  </View>
                );
              })}
            </Card>
          ) : null}

          <Caption>Подборка</Caption>
          <Card style={{ paddingVertical: 4 }}>
            {RESOURCES.map((r) => (
              <RowLink key={r.url} title={r.title} subtitle={r.subtitle} onPress={() => void Linking.openURL(r.url)} />
            ))}
          </Card>
          <Small style={{ fontSize: 11 }}>
            Тест цветотипа предварительный: многое зависит от света и камеры. Окончательно цветотип подтверждает тренер. Косметологические процедуры — только по
            желанию и после консультации врача.
          </Small>
        </>
      ) : null}
    </Screen>
  );
}

type Data = NonNullable<ReturnType<typeof useMakeover>['data']>;

function TodayPlan({ data, onToggle }: { data: Data; onToggle: (day: number, item: number, v: boolean) => void }) {
  const { done, total } = planCount(data);
  const day = data.day !== null && data.day <= 14 ? data.day : null;
  const plan = day ? data.plan[day - 1] : null;
  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={font.title}>{plan ? `Сегодня: ${plan.title}` : 'План WOW 14'}</Text>
          <Small style={{ fontSize: 12 }}>
            Выполнено {done} из {total}
          </Small>
        </View>
        <LinkButton title="Весь план" color={ACCENT} onPress={() => router.push('/makeover-plan')} />
      </View>
      <ProgressBar value={total ? done / total : 0} color={ACCENT} />
      {plan
        ? plan.items.map((it, i) => <Checkbox key={i} checked={isDone(data, day!, i)} label={it} onChange={(v) => onToggle(day!, i, v)} />)
        : (
          <Small style={{ fontSize: 12 }}>
            {data.day === null ? '14 дней до первых заметных изменений: диагностика, новый образ, волосы, уход, гардероб и FIRST REVEAL.' : 'Первые 14 дней позади — дальше закрепляем новый образ.'}
          </Small>
        )}
    </Card>
  );
}

function PhotosCard({ data }: { data: Data }) {
  const at = (c: number) => data.photos.filter((p) => p.checkpoint === c).length;
  const cur = data.checkpoint;
  const start = at(1);
  return (
    <Card onPress={() => router.push('/makeover-photos')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: '#14283D', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="images-outline" size={20} color={ACCENT} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={font.title}>Фото «до и после»</Text>
        <Small style={{ fontSize: 12 }}>
          {start < SHOTS.length
            ? `Точка А: ${start} из ${SHOTS.length} кадров`
            : cur > 1
              ? `День ${cur}: ${at(cur)} из ${SHOTS.length} кадров`
              : 'Точка А снята — следующие кадры на день 14'}
        </Small>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
    </Card>
  );
}

function ColorCard({ data }: { data: Data }) {
  const s = seasonById(data.season);
  return (
    <Card onPress={() => router.push('/makeover-color')} style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: '#14283D', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="color-palette-outline" size={20} color={ACCENT} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={font.title}>{s ? `Цветотип: ${s.name}` : 'Цветотип'}</Text>
          <Small style={{ fontSize: 12 }}>{s ? (data.seasonConfirmed ? 'подтвердил тренер' : 'предварительно — тренер подтвердит') : 'тест с цветными рамками — 3 минуты'}</Small>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
      </View>
      {s ? <Swatches list={s.palette} size={18} /> : null}
    </Card>
  );
}

function AiCard({ data }: { data: Data }) {
  const s = seasonById(data.ai?.result.color.season);
  const sub = !data.aiAvailable
    ? 'скоро: цветотип, стрижка, стиль по вашим фото'
    : data.aiRun?.status === 'pending'
      ? 'разбираем образ…'
      : data.ai
        ? `${s ? s.name + ' · ' : ''}разбор от ${formatDayMonth(data.ai.createdAt.slice(0, 10))}`
        : 'цветотип, стрижка, уход и стиль по вашим фото';
  return (
    <Card onPress={() => router.push('/makeover-ai')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: '#14283D', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="sparkles-outline" size={20} color={ACCENT} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={font.title}>ИИ-разбор образа</Text>
        <Small style={{ fontSize: 12 }}>{sub}</Small>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
    </Card>
  );
}

function LooksCard({ data }: { data: Data }) {
  const done = data.looks.filter((l) => l.status === 'done').length;
  const chosen = data.looks.filter((l) => l.chosen).length;
  const sub = !data.looksAvailable
    ? 'скоро: новая причёска и стиль на вашем фото'
    : data.looks.some((l) => l.status === 'pending')
      ? 'примеряем…'
      : done
        ? `примерок: ${done}${chosen ? ` · мой выбор: ${chosen}` : ''}`
        : 'причёска, макияж или груминг, стиль — на вашем фото';
  return (
    <Card onPress={() => router.push('/makeover-looks')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: '#14283D', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="color-wand-outline" size={20} color={ACCENT} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={font.title}>Примерка образа</Text>
        <Small style={{ fontSize: 12 }}>{sub}</Small>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
    </Card>
  );
}
