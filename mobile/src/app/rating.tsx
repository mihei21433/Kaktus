/**
 * Рейтинг шагов: топ недели в потоке. Участник видит своё место и сколько не хватает до следующего.
 * Команда открывает тот же экран со streamId — видит рейтинг потока.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Avatar, LoadState } from '@/components/mod-ui';
import { useQuery } from '@/data/mod';
import type { Rating } from '@/data/types';
import { formatDayMonth, formatNumber, plural } from '@/lib/date';
import { Card, Header, Screen, Segmented, Small, ui } from '@/ui';
import { colors, font } from '@/theme';

type Week = 'current' | 'previous';
const MEDAL = ['🥇', '🥈', '🥉'];
const steps = (n: number) => `${formatNumber(n)} ${plural(n, ['шаг', 'шага', 'шагов'])}`;

export default function RatingScreen() {
  const { streamId } = useLocalSearchParams<{ streamId?: string }>();
  const [week, setWeek] = useState<Week>('current');
  const path = streamId ? `/v1/mod/streams/${streamId}/rating?week=${week}` : `/v1/me/rating?week=${week}`;
  const { data, error, loading, reload } = useQuery<Rating>(path);

  return (
    <Screen header={<Header title="Рейтинг шагов" onBack={() => router.back()} />}>
      <Segmented<Week>
        value={week}
        onChange={setWeek}
        options={[
          { value: 'current', label: 'Эта неделя' },
          { value: 'previous', label: 'Прошлая' },
        ]}
      />
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Small style={{ fontSize: 12 }}>
            {formatDayMonth(data.week.from)} — {formatDayMonth(data.week.to)} · в рейтинге {data.total} из {data.participants}
          </Small>

          {!streamId ? (
            data.me ? (
              <Card background={colors.greenDim} borderColor="#2C5A3C" style={{ gap: 6 }}>
                <Text style={font.title}>
                  {data.me.rank <= 3 ? `${MEDAL[data.me.rank - 1]} ` : ''}Вы на {data.me.rank}-м месте из {data.total}
                </Text>
                <Small color={colors.text}>
                  {steps(data.me.total)} · в среднем {formatNumber(data.me.avgPerDay)} в день
                </Small>
                {data.me.toNext > 0 && data.week.current ? (
                  <Small style={{ fontSize: 12 }} color={colors.green}>
                    До {data.me.rank - 1}-го места — {steps(data.me.toNext)}
                  </Small>
                ) : data.me.rank === 1 ? (
                  <Small style={{ fontSize: 12 }} color={colors.green}>
                    {data.week.current ? 'Вы лидер недели — держите темп!' : 'Вы были лидером недели!'}
                  </Small>
                ) : null}
              </Card>
            ) : (
              <Card>
                <Small color={colors.text}>{data.week.current ? 'Шагов на этой неделе пока нет — пройдитесь, и вы появитесь в рейтинге.' : 'На прошлой неделе шагов не было.'}</Small>
              </Card>
            )
          ) : null}

          {data.rows.length ? (
            <Card style={{ gap: 12 }}>
              {data.rows.map((r) => (
                <View key={r.membershipId} style={[ui.row, { gap: 10 }]}>
                  <Text style={{ width: 28, textAlign: 'center', color: colors.textSecondary, fontWeight: '700', fontSize: r.rank <= 3 ? 18 : 14 }}>
                    {r.rank <= 3 ? MEDAL[r.rank - 1] : r.rank}
                  </Text>
                  <Avatar name={r.name} size={32} uri={r.avatarUrl} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: r.isMe ? colors.green : colors.text, fontSize: 15, fontWeight: r.isMe ? '700' : '400' }} numberOfLines={1}>
                      {r.name}
                      {r.isMe ? ' (вы)' : ''}
                    </Text>
                    <Small style={{ fontSize: 11 }}>
                      в среднем {formatNumber(r.avgPerDay)} в день{r.manual ? ' · есть ввод вручную' : ''}
                    </Small>
                  </View>
                  <Text style={{ color: colors.text, fontWeight: '700' }}>{formatNumber(r.total)}</Text>
                </View>
              ))}
            </Card>
          ) : (
            <Small>Пока в рейтинге никого нет.</Small>
          )}

          <Small style={{ fontSize: 11 }}>
            В рейтинге — имя и первая буква фамилии. Шаги из телефона приходят автоматически; «есть ввод вручную» — на неделе были шаги, введённые
            руками.
          </Small>
        </>
      ) : null}
    </Screen>
  );
}
