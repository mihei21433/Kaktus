/** Сводная таблица индекса здоровья по потоку: участники × замеры, плашки, частые отклонения, «Напомнить». */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Avatar, LoadState } from '@/components/mod-ui';
import { api, ApiError } from '@/data/api';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { Button, Caption, Card, ConfirmDialog, Header, LinkButton, ProgressBar, Screen, Small, Stat, ui } from '@/ui';
import { colors } from '@/theme';

type Health = {
  stream: { id: string; name: string };
  targetIndex: number;
  measurements: { id: string; name: string; deadline: string; open: boolean }[];
  currentId: string | null;
  rows: { membershipId: string; name: string; avatarUrl: string | null; cells: Record<string, number | null>; last: number | null; submittedCurrent: boolean | null }[];
  summary: { total: number; avg: number | null; dynamics: number | null; notSubmitted: number | null; reached: number };
  deviations: { indicatorId: string; name: string; count: number; of: number }[];
};

const NAME_W = 140;
const CELL_W = 92;

export default function HealthTable() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<Health>(`/v1/mod/streams/${id}/health`);
  const [sort, setSort] = useState<'name' | 'index'>('index');
  const [confirm, setConfirm] = useState(false);
  const [sent, setSent] = useState<number | null>(null);

  const color = (v: number | null) => (v === null ? colors.red : v >= (data?.targetIndex ?? 75) ? colors.green : v >= 50 ? colors.orange : colors.red);
  const rows = data
    ? [...data.rows].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : (b.last ?? -1) - (a.last ?? -1)))
    : [];
  const current = data?.measurements.find((m) => m.id === data.currentId);

  const remind = async () => {
    try {
      setSent((await api<{ sent: number }>('POST', `/v1/mod/streams/${id}/remind-measurement`)).sent);
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось отправить');
    }
  };

  return (
    <Screen
      header={<Header title="Индекс здоровья" onBack={() => router.back()} />}
      footer={
        data && current && data.summary.notSubmitted ? (
          <Button
            title={sent !== null ? `Напомнили ${sent}` : `Напомнить ${data.summary.notSubmitted}`}
            variant="secondary"
            disabled={sent !== null}
            onPress={() => setConfirm(true)}
          />
        ) : undefined
      }>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <View style={[ui.row, { justifyContent: 'space-between' }]}>
            <Small style={{ flex: 1 }}>
              {data.stream.name} · {data.summary.total} участн. · цель — индекс {data.targetIndex}%
            </Small>
            <LinkButton title={sort === 'index' ? 'По индексу ↓' : 'По имени ↓'} color={colors.blue} onPress={() => setSort(sort === 'index' ? 'name' : 'index')} />
          </View>

          {data.measurements.length === 0 ? (
            <Card>
              <Small color={colors.text}>Замеров ещё не было. Откройте замер в «Настройки потока → Анализы» — таблица заполнится сама, когда участники зальют анализы.</Small>
            </Card>
          ) : (
            <Card style={{ paddingHorizontal: 0, paddingVertical: 4 }}>
              <View style={{ flexDirection: 'row' }}>
                <View style={{ width: NAME_W }}>
                  <Text style={{ color: colors.textMuted, fontSize: 11, paddingHorizontal: 12, paddingVertical: 8 }}>ИМЯ</Text>
                  {rows.map((r) => (
                    <Pressable
                      key={r.membershipId}
                      onPress={() => router.push({ pathname: '/mod/member/[id]', params: { id: r.membershipId } })}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                      <Avatar name={r.name} size={22} uri={r.avatarUrl} />
                      <Text numberOfLines={1} style={{ color: colors.text, fontSize: 13, flex: 1 }}>
                        {r.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View>
                    <View style={{ flexDirection: 'row' }}>
                      {data.measurements.map((m) => (
                        <Text key={m.id} numberOfLines={1} style={{ width: CELL_W, color: colors.textMuted, fontSize: 11, paddingVertical: 8, textAlign: 'center' }}>
                          {m.name}
                        </Text>
                      ))}
                      <Text style={{ width: 64, color: colors.textMuted, fontSize: 11, paddingVertical: 8, textAlign: 'center' }}>ИТОГ</Text>
                    </View>
                    {rows.map((r) => (
                      <View key={r.membershipId} style={{ flexDirection: 'row', height: 40, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border }}>
                        {data.measurements.map((m) => {
                          const v = r.cells[m.id];
                          return (
                            <Text key={m.id} style={{ width: CELL_W, textAlign: 'center', fontSize: 13, color: v === null ? colors.red : colors.text }}>
                              {v === null ? 'нет' : `${v}%`}
                            </Text>
                          );
                        })}
                        <Text style={{ width: 64, textAlign: 'center', fontSize: 13, fontWeight: '700', color: color(r.last) }}>{r.last === null ? '—' : `${r.last}%`}</Text>
                      </View>
                    ))}
                  </View>
                </ScrollView>
              </View>
            </Card>
          )}

          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Stat label="Средний индекс" value={data.summary.avg === null ? '—' : `${data.summary.avg}%`} sub={`цель ${data.targetIndex}%`} />
            <Stat
              label="Динамика"
              value={data.summary.dynamics === null ? '—' : `${data.summary.dynamics > 0 ? '+' : ''}${data.summary.dynamics}`}
              sub={data.summary.dynamics === null ? 'нужно два замера' : 'в среднем к прошлому замеру'}
              subColor={data.summary.dynamics !== null && data.summary.dynamics < 0 ? colors.red : undefined}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Stat
              label={current ? `Не сдали «${current.name}»` : 'Не сдали'}
              value={data.summary.notSubmitted === null ? '—' : String(data.summary.notSubmitted)}
              sub={current ? 'замер открыт' : 'нет открытого замера'}
              subColor={data.summary.notSubmitted ? colors.orange : undefined}
            />
            <Stat label="Достигли цели" value={`${data.summary.reached} из ${data.summary.total}`} sub={`индекс ≥ ${data.targetIndex}%`} />
          </View>

          {data.deviations.length ? (
            <>
              <Caption>Самые частые отклонения</Caption>
              <Card style={{ gap: 10 }}>
                {data.deviations.map((d) => (
                  <View key={d.indicatorId} style={{ gap: 4 }}>
                    <View style={[ui.row, { justifyContent: 'space-between' }]}>
                      <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>{d.name}</Text>
                      <Text style={{ color: colors.red, fontSize: 13, fontWeight: '700' }}>
                        {d.count} из {d.of}
                      </Text>
                    </View>
                    <ProgressBar value={d.count / Math.max(1, d.of)} color={colors.red} height={4} />
                  </View>
                ))}
              </Card>
              <Small style={{ fontSize: 11 }}>По последнему сданному замеру каждого участника: показатель ниже или выше нормы потока.</Small>
            </>
          ) : null}
          <Small style={{ fontSize: 11 }}>
            Таблица считается автоматически при заливке анализов. Просмотр записывается в журнал доступа каждого участника.
          </Small>
        </>
      ) : null}
      <ConfirmDialog
        visible={confirm}
        title={`Напомнить ${data?.summary.notSubmitted ?? 0} участникам?`}
        message={`Каждый, кто не сдал замер «${current?.name ?? ''}», получит пуш «Пора сдать анализы». Без подробностей о здоровье.`}
        confirmLabel="Напомнить"
        destructive={false}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void remind();
        }}
      />
    </Screen>
  );
}
