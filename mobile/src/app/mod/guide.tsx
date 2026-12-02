/** Инструкция для команды: разделы раскрываются по нажатию. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LegalBody } from '@/components/legal-body';
import { TEAM_GUIDE } from '@/guide/team-guide';
import { Card, Header, Ionicons, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function TeamGuideScreen() {
  const [open, setOpen] = useState<string | null>('roles');
  return (
    <Screen header={<Header title="Инструкция" onBack={() => router.back()} />}>
      <Small>Как работать в кабинете команды «Кактуса». Нажмите на раздел, чтобы раскрыть.</Small>
      {TEAM_GUIDE.map((s) => (
        <View key={s.id} style={{ gap: 6 }}>
          <Pressable onPress={() => setOpen(open === s.id ? null : s.id)} accessibilityRole="button">
            <Card style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14 }}>
              <Text style={[font.title, { flex: 1, fontSize: 15 }]}>{s.title}</Text>
              <Ionicons name={open === s.id ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
            </Card>
          </Pressable>
          {open === s.id ? <LegalBody doc={{ id: 'terms', title: s.title, short: '', blocks: s.blocks }} /> : null}
        </View>
      ))}
    </Screen>
  );
}
