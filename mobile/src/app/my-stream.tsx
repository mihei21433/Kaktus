import { router } from 'expo-router';
import { Linking, Text, View } from 'react-native';

import { Avatar } from '@/components/mod-ui';

import { useApp } from '@/data/store';
import { Button, Caption, Card, Header, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

export default function MyStream() {
  const { state } = useApp();
  const s = state.membership.stream!;
  const sections = [
    [s.modules.statements, 'Утренние заявления'],
    [true, 'Отчёты по задачам'],
    [s.modules.analyses, 'Анализы и индекс здоровья'],
    [s.modules.goals, 'Цели по срокам'],
    [s.modules.steps, 'Шаги и физнормативы'],
    [s.modules.ai, 'ИИ-сводки и рекомендации'],
  ] as const;
  return (
    <Screen header={<Header title="Мой поток" onBack={() => router.back()} />}>
      <Text style={font.h2}>{s.name}</Text>
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar name={s.moderator} size={48} uri={s.moderatorAvatarUrl} />
          <View style={{ flex: 1, gap: 2 }}>
            <Caption>Модератор</Caption>
            <Text style={font.title}>{s.moderator}</Text>
            {s.moderatorPhone ? <Small>{s.moderatorPhone}</Small> : null}
          </View>
        </View>
        {s.moderatorPhone ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Позвонить" variant="secondary" small style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${s.moderatorPhone}`)} />
            <Button
              title="WhatsApp"
              variant="secondary"
              small
              style={{ flex: 1 }}
              onPress={() => Linking.openURL(`https://wa.me/${s.moderatorPhone!.replace(/\D/g, '')}`)}
            />
          </View>
        ) : (
          <Small style={{ fontSize: 12 }}>Модератор пока не указал телефон для связи.</Small>
        )}
      </Card>
      <Card style={{ gap: 6 }}>
        <Caption>Разделы потока</Caption>
        {sections
          .filter(([on]) => on)
          .map(([, label]) => (
            <Text key={label} style={{ color: colors.text, fontSize: 14 }}>
              ✓ {label}
            </Text>
          ))}
      </Card>
    </Screen>
  );
}
