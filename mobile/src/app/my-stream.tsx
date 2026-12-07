/** Мой поток: команда потока (владелец — с телефоном для связи) и разделы, которые включены. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { Avatar } from '@/components/mod-ui';
import { api } from '@/data/api';
import { useApp } from '@/data/store';
import { ratingOn } from '@/data/types';
import { Button, Caption, Card, Header, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

type TeamMember = { id: string; name: string; role: string; avatarUrl: string | null; phone: string | null; main: boolean };

export default function MyStream() {
  const { state } = useApp();
  const s = state.membership.stream!;
  // пока команда не загрузилась (или нет связи) — показываем владельца потока из сохранённых данных
  const fallback: TeamMember[] = [{ id: 'owner', name: s.moderator, role: 'Тренер', avatarUrl: s.moderatorAvatarUrl ?? null, phone: s.moderatorPhone ?? null, main: true }];
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  useEffect(() => {
    if (state.demo) return;
    api<{ members: TeamMember[] }>('GET', '/v1/me/team')
      .then((r) => setTeam(r.members))
      .catch(() => {});
  }, [state.demo]);
  const members = team ?? fallback;

  const sections = [
    [s.modules.statements, 'Утренние заявления'],
    [true, 'Задачи и цели по сферам'],
    [s.modules.goals, 'Цели по срокам'],
    [s.modules.steps, 'Шаги и физнормативы'],
    [ratingOn(s), 'Рейтинг шагов'],
    [s.modules.analyses, 'Анализы и индекс здоровья'],
    [!!s.modules.blog, 'Личный блог'],
    [true, 'Make Over'],
    [true, 'Календарь мероприятий'],
    [true, 'Папка VP'],
    [s.modules.ai, 'ИИ-сводки и рекомендации'],
  ] as const;

  return (
    <Screen header={<Header title="Мой поток" onBack={() => router.back()} />}>
      <Text style={font.h2}>{s.name}</Text>
      <Caption>Команда потока</Caption>
      {members.map((m) => (
        <Card key={m.id} style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name={m.name} size={m.main ? 48 : 40} uri={m.avatarUrl} />
            <View style={{ flex: 1, gap: 2 }}>
              <Caption>{m.role}</Caption>
              <Text style={font.title}>{m.name}</Text>
              {m.phone ? <Small>{m.phone}</Small> : null}
            </View>
          </View>
          {m.phone ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title="Позвонить" variant="secondary" small style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${m.phone}`)} />
              <Button title="WhatsApp" variant="secondary" small style={{ flex: 1 }} onPress={() => Linking.openURL(`https://wa.me/${m.phone!.replace(/\D/g, '')}`)} />
            </View>
          ) : m.main ? (
            <Small style={{ fontSize: 12 }}>Телефон для связи пока не указан.</Small>
          ) : null}
        </Card>
      ))}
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
