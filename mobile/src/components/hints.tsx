/** Подсказки помощника на главном экране: не больше двух, любую можно скрыть до завтра. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { useApp } from '@/data/store';
import { buildHints, Hint } from '@/lib/hints';
import { Caption, Card, LinkButton, Small } from '@/ui';
import { colors, font } from '@/theme';

const STYLE = {
  warn: { bg: colors.orangeDim, border: '#5A4520', color: colors.orange },
  info: { bg: '#14243A', border: '#1E3A5C', color: colors.blue },
  praise: { bg: colors.greenDim, border: '#2C5A3C', color: colors.green },
};

export function HintCards({ today }: { today: string }) {
  const { state } = useApp();
  const key = `kaktus-hints-hidden-${today}`;
  const [hidden, setHidden] = useState<string[] | null>(null);
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((v) => setHidden(v ? JSON.parse(v) : []))
      .catch(() => setHidden([]));
  }, [key]);
  const hints = useMemo(() => buildHints(state, today), [state, today]);
  if (!hidden) return null;
  const shown = hints.filter((h) => !hidden.includes(h.id)).slice(0, 2);

  const hide = (h: Hint) => {
    const next = [...hidden, h.id];
    setHidden(next);
    AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => {});
  };

  return (
    <>
      {shown.map((h) => {
        const s = STYLE[h.tone];
        return (
          <Card key={h.id} background={s.bg} borderColor={s.border} style={{ gap: 6 }}>
            <Caption color={s.color}>{h.tone === 'praise' ? 'Так держать' : 'Подсказка'}</Caption>
            <Text style={[font.title, { fontSize: 15 }]}>{h.title}</Text>
            <Small color={colors.text} style={{ fontSize: 13 }}>
              {h.text}
            </Small>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              {h.action ? (
                <LinkButton
                  title={`${h.action.label} ›`}
                  color={s.color}
                  onPress={() => router.push((h.action!.params ? { pathname: h.action!.href, params: h.action!.params } : h.action!.href) as Href)}
                />
              ) : null}
              <LinkButton title="Скрыть" color={colors.textSecondary} onPress={() => hide(h)} />
            </View>
          </Card>
        );
      })}
    </>
  );
}
