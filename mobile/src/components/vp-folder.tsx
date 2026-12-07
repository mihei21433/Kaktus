/** Папка VP: оформление текста разделов и экран-список (общий для вкладки участника и команды). */
import { router } from 'expo-router';
import { Fragment } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { useFolder, vpFill } from '@/data/folder';
import { Card, Ionicons, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

const LOGO = require('../../assets/images/vector-logo.png');
export const GOLD = '#D2A679';

/** **жирный** внутри строки */
function Inline({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <Text key={i} style={{ fontWeight: '700', color: colors.text }}>
            {p}
          </Text>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

/** Схема «Гипотеза → Действие → Анализ» (треугольник со стрелками). */
export function CycleTriangle() {
  const W = 280;
  const H = 230;
  const A = { x: W / 2, y: 20 };
  const B = { x: W - 20, y: H - 30 };
  const C = { x: 20, y: H - 30 };
  const line = (p: { x: number; y: number }, q: { x: number; y: number }, key: string) => {
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    const ang = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
    return (
      <View key={key} style={{ position: 'absolute', left: (p.x + q.x) / 2 - len / 2, top: (p.y + q.y) / 2 - 1, width: len, height: 2, backgroundColor: colors.text, transform: [{ rotate: `${ang}deg` }] }}>
        <Ionicons name="chevron-forward" size={18} color={colors.text} style={{ position: 'absolute', right: -6, top: -8 }} />
      </View>
    );
  };
  const label = (text: string, x: number, y: number, rot: number) => (
    <Text key={text} style={{ position: 'absolute', left: x - 70, top: y - 12, width: 140, textAlign: 'center', color: colors.text, fontSize: 16, fontStyle: 'italic', fontWeight: '600', letterSpacing: 1, transform: [{ rotate: `${rot}deg` }] }}>
      {text}
    </Text>
  );
  return (
    <View style={{ alignSelf: 'center', width: W, height: H + 20, marginVertical: 8 }} accessibilityLabel="Гипотеза, действие, анализ — по кругу">
      {line(C, A, 'ca')}
      {line(A, B, 'ab')}
      {line(B, C, 'bc')}
      {label('ГИПОТЕЗА', (C.x + A.x) / 2 - 22, (C.y + A.y) / 2 - 10, -56)}
      {label('ДЕЙСТВИЕ', (A.x + B.x) / 2 + 22, (A.y + B.y) / 2 - 10, 56)}
      {label('АНАЛИЗ', W / 2, H - 4, 0)}
    </View>
  );
}

/**
 * Текст раздела. Разметка: пустая строка — новый абзац; «# » — подзаголовок; **жирный**;
 * строка «::треугольник» — схема.
 */
export function VpText({ body }: { body: string }) {
  const blocks = body.replace(/\r/g, '').split(/\n\s*\n/);
  return (
    <View style={{ gap: 12 }}>
      {blocks.map((block, bi) => (
        <View key={bi} style={{ gap: 4 }}>
          {block.split('\n').map((line, li) => {
            const t = line.trim();
            if (!t) return null;
            if (t === '::треугольник') return <CycleTriangle key={li} />;
            if (t.startsWith('# ')) {
              return (
                <Text key={li} style={{ color: GOLD, fontSize: 15, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase', marginTop: bi || li ? 6 : 0 }}>
                  {t.slice(2)}
                </Text>
              );
            }
            return (
              <Text key={li} style={{ color: colors.textSecondary, fontSize: 15, lineHeight: 22 }}>
                <Inline text={t} />
              </Text>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Логотип VECTOR PRO. */
export function VpLogo() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Image source={LOGO} resizeMode="contain" style={{ width: 110, height: 24 }} accessibilityLabel="Vector" />
      <Text style={{ color: GOLD, fontSize: 19, fontWeight: '300', letterSpacing: 2 }}>PRO</Text>
    </View>
  );
}

/** Вкладка «Папка VP»: видение сверху, ниже разделы. */
export function FolderScreen() {
  const { data, error } = useFolder();
  const [first, ...rest] = data?.sections ?? [];

  return (
    <Screen inTabs>
      <View style={{ gap: 6 }}>
        <VpLogo />
        <Text style={font.h1}>Папка VP</Text>
      </View>

      {!data ? (
        <Small>{error ?? 'Загружаем…'}</Small>
      ) : (
        <>
          {first ? (
            <Card background="#141414" borderColor="#2A2A2A" style={{ gap: 10 }} onPress={() => router.push({ pathname: '/folder/[id]', params: { id: first.id } })}>
              <VpText body={vpFill(first.body, data.number)} />
            </Card>
          ) : null}

          <View style={{ gap: 8 }}>
            {rest.map((s, i) => (
              <Pressable
                key={s.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/folder/[id]', params: { id: s.id } })}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 14,
                  borderRadius: 14,
                  backgroundColor: colors.card,
                  borderWidth: 1,
                  borderColor: colors.border,
                  opacity: pressed ? 0.85 : 1,
                })}>
                <Text style={{ width: 26, color: GOLD, fontSize: 14, fontWeight: '700' }}>{String(i + 2).padStart(2, '0')}</Text>
                <Text style={{ flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' }}>{vpFill(s.title, data.number)}</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </Pressable>
            ))}
          </View>

          {data.canEdit ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/folder-edit')}
              style={{ padding: 14, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, alignItems: 'center' }}>
              <Text style={{ color: GOLD, fontSize: 15, fontWeight: '600' }}>+ Добавить раздел</Text>
            </Pressable>
          ) : null}
          {data.canEdit ? <Small style={{ fontSize: 12 }}>Вы тренер или владелец: откройте раздел и нажмите «Изменить». Изменения сразу видят все.</Small> : null}
          {error ? <Small style={{ fontSize: 12 }}>{error}</Small> : null}
        </>
      )}
    </Screen>
  );
}
