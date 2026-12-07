/** Результат ИИ-разбора образа: цветотип, лицо, волосы, уход, стиль и первые шаги. Общий для участника и тренера. */
import type { ReactNode } from 'react';
import { Platform, Share, Text, View } from 'react-native';

import { ACCENT, Swatches } from '@/components/makeover-ui';
import type { LookResult } from '@/data/makeover';
import { formatDayMonth } from '@/lib/date';
import { AI_CONFIDENCE, AI_TRAITS, STYLE_DIRECTIONS, seasonById } from '@/lib/makeover';
import { Caption, Card, LinkButton, Small, Tag } from '@/ui';
import { colors, font } from '@/theme';

const CONFIDENCE_COLOR: Record<string, string> = { low: colors.orange, medium: colors.blue, high: colors.green };

function Line({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Small color={colors.text}>
      <Text style={{ fontWeight: '700' }}>{title}: </Text>
      {children}
    </Small>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <View style={{ gap: 4 }}>
      {items.map((t, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          <Small style={{ color: ACCENT }}>•</Small>
          <Small color={colors.text} style={{ flex: 1 }}>
            {t}
          </Small>
        </View>
      ))}
    </View>
  );
}

export function LookResultView({ result, createdAt, forTeam }: { result: LookResult; createdAt: string; forTeam?: boolean }) {
  const season = seasonById(result.color.season);
  const alt = seasonById(result.color.alternative);
  const style = STYLE_DIRECTIONS[result.style.direction];
  const c = result.color;

  const shareNote = () => {
    const text = `Записка для мастера\n\n${result.hair.masterNote}`;
    if (Platform.OS === 'web') void navigator.clipboard?.writeText(text);
    else void Share.share({ message: text });
  };

  return (
    <>
      <Card background="#0F1B2B" borderColor="#1E3A5C" style={{ gap: 8 }}>
        <Text style={{ color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }}>ИИ-РАЗБОР · {formatDayMonth(createdAt.slice(0, 10))}</Text>
        <Small color={colors.text}>{result.summary}</Small>
      </Card>

      {!result.photoQuality.ok || result.photoQuality.issues.length ? (
        <Card borderColor={colors.orange} style={{ gap: 6 }}>
          <Text style={[font.title, { color: colors.orange }]}>{result.photoQuality.ok ? 'Замечания к фото' : 'Фото мешают точному разбору'}</Text>
          <List items={result.photoQuality.issues} />
          {result.photoQuality.ok ? null : (
            <Small style={{ fontSize: 12 }}>Переснимите при дневном свете, без фильтров и макияжа — и запустите разбор ещё раз.</Small>
          )}
        </Card>
      ) : null}

      <Caption>Цветотип</Caption>
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[font.h2, { flex: 1 }]}>{season?.name ?? c.season}</Text>
          <Tag label={AI_CONFIDENCE[c.confidence] ?? c.confidence} color={CONFIDENCE_COLOR[c.confidence] ?? colors.blue} />
        </View>
        {season ? <Swatches list={season.palette} size={24} /> : null}
        <Small color={colors.text}>{c.why}</Small>
        <Small style={{ fontSize: 12 }}>
          Подтон {AI_TRAITS.undertone[c.undertone]} · контраст {AI_TRAITS.contrast[c.contrast]} · глубина {AI_TRAITS.depth[c.depth]} · насыщенность{' '}
          {AI_TRAITS.chroma[c.chroma]}
        </Small>
        {alt ? <Small style={{ fontSize: 12 }}>Второй вариант: {alt.name}</Small> : null}
        <Small style={{ fontSize: 11 }}>
          {forTeam ? 'Это гипотеза ИИ. Подтвердите цветотип после драпировки вживую.' : 'Это гипотеза ИИ — окончательно цветотип подтверждает тренер.'}
        </Small>
      </Card>

      <Caption>Лицо и брови</Caption>
      <Card style={{ gap: 6 }}>
        <Line title="Форма лица">{result.face.shape}</Line>
        <Line title="Подчеркнуть">{result.face.features}</Line>
        <Line title="Брови">{result.brows}</Line>
      </Card>

      <Caption>Волосы</Caption>
      <Card style={{ gap: 8 }}>
        <Small style={{ fontSize: 12 }}>Стрижки и формы</Small>
        <List items={result.hair.cuts} />
        <Small style={{ fontSize: 12 }}>Оттенки</Small>
        <List items={result.hair.colors} />
        <Line title="Избегать">{result.hair.avoid}</Line>
        <View style={{ backgroundColor: colors.cardAlt, borderRadius: 12, padding: 12, gap: 6 }}>
          <Text style={[font.title, { fontSize: 14 }]}>Записка для мастера</Text>
          <Small color={colors.text}>{result.hair.masterNote}</Small>
          <LinkButton title={Platform.OS === 'web' ? 'Скопировать' : 'Отправить мастеру'} color={ACCENT} onPress={shareNote} />
        </View>
      </Card>

      <Caption>Макияж, груминг и уход</Caption>
      <Card style={{ gap: 6 }}>
        <Small color={colors.text}>{result.makeupOrGrooming}</Small>
        <Line title="Уход">{result.skin}</Line>
      </Card>

      <Caption>Стиль</Caption>
      <Card style={{ gap: 8 }}>
        <Text style={font.h2}>{style?.name ?? result.style.direction}</Text>
        {style ? <Small style={{ fontSize: 12 }}>{style.about}</Small> : null}
        <Small color={colors.text}>{result.style.why}</Small>
        <Small style={{ fontSize: 12 }}>Силуэты</Small>
        <List items={result.style.silhouettes} />
        <Small style={{ fontSize: 12 }}>С чего начать</Small>
        <List items={result.style.keyPieces} />
        <Line title="Избегать">{result.style.avoid}</Line>
      </Card>

      <Caption>Первые шаги на 14 дней</Caption>
      <Card style={{ gap: 6 }}>
        {result.first14.map((t, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
            <Text style={{ color: ACCENT, fontWeight: '800', width: 18 }}>{i + 1}</Text>
            <Small color={colors.text} style={{ flex: 1 }}>
              {t}
            </Small>
          </View>
        ))}
      </Card>
    </>
  );
}
