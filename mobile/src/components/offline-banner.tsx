/** Плашка «Нет связи»: сколько отметок ждут отправки. Исчезает сама, когда всё ушло на сервер. */
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { OutboxStatus, subscribe } from '@/data/outbox';
import { plural } from '@/lib/date';
import { colors } from '@/theme';

export function OfflineBanner() {
  const [st, setSt] = useState<OutboxStatus>({ pending: 0, sending: false, offline: false });
  const insets = useSafeAreaInsets();
  useEffect(() => subscribe(setSt), []);
  if (!st.pending || (!st.offline && !st.sending)) return null;
  const n = `${st.pending} ${plural(st.pending, ['отметка', 'отметки', 'отметок'])}`;
  return (
    <View style={[styles.banner, { top: insets.top + 6 }]} pointerEvents="none" accessibilityLiveRegion="polite">
      <Text style={styles.text}>{st.offline && !st.sending ? `Нет связи · ${n} сохранены на телефоне и отправятся сами` : `Отправляем ${n}…`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: '#2A2414',
    borderColor: '#5A4520',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  text: { color: colors.orange, fontSize: 13, textAlign: 'center' },
});
