/** Рабочий стол участника: приветствие, заявление, напоминания и плитки сфер. */
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { HintCards } from '@/components/hints';
import { Avatar } from '@/components/mod-ui';
import { SphereTile } from '@/components/sphere-tile';
import { tasksForDate, useApp } from '@/data/store';
import { diffDays, formatDayMonth, formatTime, parseKey, todayInZone, todayKey } from '@/lib/date';
import { Sphere, spheres } from '@/lib/spheres';
import { Caption, Card, Ionicons, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

const WEEKDAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

/** Ряд плиток: в верхнем — по три, в остальных — по две. */
function rows(list: Sphere[], per: number): Sphere[][] {
  const out: Sphere[][] = [];
  for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per));
  return out;
}

export default function HomeScreen() {
  const { state } = useApp();
  const today = todayKey();
  const stream = state.membership.stream!;
  // день программы — по часовому поясу потока, как в кабинете команды
  const day = Math.min(stream.durationDays, Math.max(1, diffDays(todayInZone(stream.timezone), stream.startDate) + 1));
  const firstName = (state.profile.name || '').trim().split(/\s+/)[0];
  const statement = state.statements[today];
  const tasks = tasksForDate(state.tasks, today);
  const doneCount = tasks.filter((t) => t.completions[today]).length;
  const s = spheres(state);

  return (
    <Screen inTabs>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Small style={{ fontSize: 13 }}>
            {WEEKDAYS[parseKey(today).getDay()]} · День {day} из {stream.durationDays}
          </Small>
          <Text style={font.h1} numberOfLines={2}>
            {firstName ? `Привет, ${firstName}` : 'Привет!'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Профиль"
          onPress={() => router.navigate('/profile')}
          style={{ width: 96, height: 96, borderRadius: 48, borderWidth: 3, borderColor: colors.green, padding: 3 }}>
          <Avatar name={state.profile.name || '?'} size={84} uri={state.profile.avatarUrl} />
        </Pressable>
      </View>

      {stream.archived ? (
        <Card borderColor="#5A4520" background={colors.orangeDim}>
          <Text style={[font.title, { fontSize: 14 }]}>Поток завершён</Text>
          <Small style={{ fontSize: 12 }} color={colors.text}>
            Поток в архиве: напоминания больше не приходят. Все ваши данные сохранены.
          </Small>
        </Card>
      ) : null}

      {state.analyses?.current && !state.analyses.current.submitted ? (
        <Card background="#14243A" borderColor="#1E3A5C" onPress={() => router.push('/analyses')} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={[font.title, { fontSize: 14 }]}>Сдайте анализы до {formatDayMonth(state.analyses.current.deadline)}</Text>
            <Small style={{ fontSize: 12 }}>Замер «{state.analyses.current.name}» открыт</Small>
          </View>
          <Text style={{ color: colors.blue, fontWeight: '600' }}>Загрузить ›</Text>
        </Card>
      ) : null}

      <HintCards today={today} />

      {stream.modules.statements ? (
        <Card
          background={statement ? colors.card : colors.greenDim}
          borderColor={statement ? colors.border : '#2C5A3C'}
          onPress={() => router.push('/statement')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Ionicons name={statement ? 'checkmark-circle' : 'mic-outline'} size={22} color={colors.green} />
          <View style={{ flex: 1 }}>
            <Text style={[font.title, { fontSize: 15 }]}>Утреннее заявление</Text>
            <Small style={{ fontSize: 12 }}>
              {statement
                ? `Отправлено в ${formatTime(statement.sentAt)} · ${statement.kind === 'voice' ? 'голос' : 'текст'}${statement.feedback ? ' · ответ команды' : ''}`
                : 'Ещё не отправлено сегодня'}
            </Small>
          </View>
          {!statement ? <Text style={{ color: colors.green, fontWeight: '700', fontSize: 13 }}>Записать</Text> : null}
          {statement?.feedback ? (
            statement.feedback.reaction ? (
              <Text style={{ fontSize: 22 }}>{statement.feedback.reaction}</Text>
            ) : (
              <Ionicons name="chatbubble-ellipses" size={20} color={colors.blue} />
            )
          ) : null}
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Caption>Мои сферы</Caption>
        <Small style={{ fontSize: 12 }}>{tasks.length ? `Сегодня: ${doneCount} из ${tasks.length} шагов` : 'На сегодня шагов нет'}</Small>
      </View>

      <View style={{ gap: 10 }}>
        {s.top.length ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {s.top.map((x) => (
              <SphereTile key={x.key} sphere={x} />
            ))}
          </View>
        ) : null}
        {s.bottom.length ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {s.bottom.map((x) => (
              <SphereTile key={x.key} sphere={x} wide />
            ))}
          </View>
        ) : null}
        {rows(s.extra, 2).map((r) => (
          <View key={r[0].key} style={{ flexDirection: 'row', gap: 10 }}>
            {r.map((x) => (
              <SphereTile key={x.key} sphere={x} wide />
            ))}
            {r.length === 1 ? <View style={{ flex: 1 }} /> : null}
          </View>
        ))}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Make Over"
        onPress={() => router.push('/makeover')}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          backgroundColor: colors.card,
          borderRadius: 18,
          paddingHorizontal: 12,
          paddingVertical: 12,
          borderTopWidth: 4,
          borderTopColor: colors.blue,
          opacity: pressed ? 0.85 : 1,
        })}>
        <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: '#14283D', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="sparkles-outline" size={18} color={colors.blue} />
        </View>
        <Text style={{ flex: 1, fontSize: 15, fontWeight: '700', color: colors.text }}>Make Over</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </Pressable>
    </Screen>
  );
}
