/**
 * Сводка по всем потокам на одном экране: участники, заявки, кому написать, выполнение задач,
 * анализы и когда команда последний раз работала с потоком. Сначала — потоки, где больше всего дел.
 */
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { ROLE_LABEL, StreamSummaryRow, useQuery } from '@/data/mod';
import { dateKey, diffDays, formatDayMonth, plural } from '@/lib/date';
import { Card, Header, Screen, Small, Stat, Tag } from '@/ui';
import { colors, font } from '@/theme';

function teamActivity(iso: string | null): { text: string; color: string } {
  if (!iso) return { text: 'команда ещё не работала', color: colors.red };
  const days = diffDays(dateKey(), dateKey(new Date(iso)));
  if (days <= 0) return { text: 'команда работала сегодня', color: colors.green };
  if (days === 1) return { text: 'команда работала вчера', color: colors.green };
  return { text: `команда работала ${days} ${plural(days, ['день', 'дня', 'дней'])} назад`, color: days >= 3 ? colors.red : colors.orange };
}

function Metric({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ minWidth: '30%', flexGrow: 1 }}>
      <Text style={{ color: color ?? colors.text, fontSize: 18, fontWeight: '700' }}>{value}</Text>
      <Small style={{ fontSize: 11 }}>{label}</Small>
    </View>
  );
}

export default function SummaryScreen() {
  const { data, error, loading, reload } = useQuery<StreamSummaryRow[]>('/v1/mod/summary');
  const rows = [...(data ?? [])].sort((a, b) => b.write + b.pending - (a.write + a.pending) || a.name.localeCompare(b.name, 'ru'));
  const total = (k: 'members' | 'pending' | 'write') => rows.reduce((n, r) => n + r[k], 0);

  return (
    <Screen header={<Header title="Сводка по потокам" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Stat label="Потоков" value={String(rows.length)} />
          <Stat label="Участников" value={String(total('members'))} />
          <Stat label="Написать" value={String(total('write'))} subColor={colors.orange} sub={total('pending') ? `заявок ${total('pending')}` : undefined} />
        </View>
      ) : null}
      {data && !rows.length ? <Small>Потоков пока нет.</Small> : null}
      {rows.map((r) => {
        const act = teamActivity(r.lastTeamActivity);
        return (
          <Card key={r.id} style={{ gap: 10 }} onPress={() => router.push({ pathname: '/mod/stream/[id]', params: { id: r.id } })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={font.title}>{r.name}</Text>
                <Small style={{ fontSize: 12 }}>
                  {r.day > r.durationDays ? 'поток завершён' : r.day < 1 ? 'ещё не начался' : `день ${r.day} из ${r.durationDays}`} · в команде {r.team}
                </Small>
              </View>
              <Tag label={(ROLE_LABEL[r.myRole] ?? 'Модератор').toUpperCase()} color={colors.blue} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 }}>
              <Metric label="участников" value={String(r.members)} />
              <Metric label="заявок" value={String(r.pending)} color={r.pending ? colors.blue : undefined} />
              <Metric label="написать" value={String(r.write)} color={r.write ? colors.orange : undefined} />
              <Metric label="задач за неделю" value={r.taskRate === null ? '—' : `${Math.round(r.taskRate * 100)} %`} />
              <Metric label="заявлений сегодня" value={`${r.statementsToday} из ${r.members}`} />
              <Metric label="похвалить" value={String(r.praise)} color={r.praise ? colors.green : undefined} />
            </View>
            {r.measurement ? (
              <Small style={{ fontSize: 12 }} color={colors.text}>
                Анализы «{r.measurement.name}»: сдали {r.measurement.submitted} из {r.members}, срок {formatDayMonth(r.measurement.deadline)}
              </Small>
            ) : null}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Small style={{ fontSize: 12, flex: 1 }} color={act.color}>
                {act.text}
              </Small>
              {r.write ? (
                <Text
                  style={{ color: colors.blue, fontWeight: '600', fontSize: 13 }}
                  onPress={() => router.push({ pathname: '/mod/attention', params: { streamId: r.id } })}>
                  Написать ›
                </Text>
              ) : null}
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}
