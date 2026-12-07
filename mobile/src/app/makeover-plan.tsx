/** План WOW 14 целиком: 14 дней с отметками. Сегодняшний день подсвечен. */
import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { ACCENT } from '@/components/makeover-ui';
import { LoadState } from '@/components/mod-ui';
import { errorText } from '@/data/analyses';
import { isDone, planCount, useMakeover } from '@/data/makeover';
import { useApp } from '@/data/store';
import { addDays, formatDayMonth } from '@/lib/date';
import { Card, Checkbox, Header, ProgressBar, Screen, Small, Tag } from '@/ui';
import { colors, font } from '@/theme';

export default function MakeoverPlan() {
  const { showError } = useApp();
  const { data, error, loading, reload, actions } = useMakeover();
  const count = data ? planCount(data) : null;

  return (
    <Screen header={<Header title="План WOW 14" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data && count ? (
        <>
          <Card style={{ gap: 8 }}>
            <Text style={font.title}>
              Выполнено {count.done} из {count.total}
            </Text>
            <ProgressBar value={count.total ? count.done / count.total : 0} color={ACCENT} />
            <Small style={{ fontSize: 12 }}>
              {data.planCustom ? 'План составил тренер вашего потока.' : 'Стандартный план VECTOR PRO: к дню 14 — первые заметные изменения и съёмка «до и после».'}
            </Small>
          </Card>
          {data.plan.map((d, i) => {
            const day = i + 1;
            const today = data.day === day;
            const all = d.items.every((_, j) => isDone(data, day, j));
            return (
              <Card key={day} borderColor={today ? ACCENT : undefined} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ color: today ? ACCENT : colors.textSecondary, fontWeight: '800', fontSize: 12, letterSpacing: 0.6 }}>ДЕНЬ {day}</Text>
                  {data.start ? <Small style={{ fontSize: 11 }}>{formatDayMonth(addDays(data.start, i))}</Small> : null}
                  <View style={{ flex: 1 }} />
                  {today ? <Tag label="сегодня" color={ACCENT} /> : all ? <Tag label="готово" /> : null}
                </View>
                <Text style={font.title}>{d.title}</Text>
                {d.items.map((it, j) => (
                  <Checkbox
                    key={j}
                    checked={isDone(data, day, j)}
                    label={it}
                    onChange={(v) => actions.setDone(day, j, v).catch((e) => showError(errorText(e, 'Не удалось отметить')))}
                  />
                ))}
              </Card>
            );
          })}
        </>
      ) : null}
    </Screen>
  );
}
