/** Make Over потока: дата старта, план и сводка по участникам — фото, цветотип, план, индекс образа. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ACCENT } from '@/components/makeover-ui';
import { Avatar, LoadState } from '@/components/mod-ui';
import { DayPicker } from '@/components/vp-calendar';
import { errorText } from '@/data/analyses';
import { api } from '@/data/api';
import { type StreamMakeover } from '@/data/makeover';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { formatDayMonth, todayKey } from '@/lib/date';
import { SHOTS, seasonById } from '@/lib/makeover';
import { Button, Caption, Card, EmptyState, Header, LinkButton, ProgressBar, RowLink, Screen, Small, Tag } from '@/ui';
import { colors, font } from '@/theme';

export default function StreamMakeoverScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<StreamMakeover>(`/v1/mod/streams/${id}/makeover`);
  const [picking, setPicking] = useState(false);
  const [date, setDate] = useState(todayKey());

  const saveStart = async (start: string | null) => {
    try {
      await api('PUT', `/v1/mod/streams/${id}/makeover`, { start });
      setPicking(false);
      await reload();
    } catch (e) {
      showError(errorText(e, 'Не удалось сохранить'));
    }
  };

  const photosLabel = (p: Record<string, number>) => {
    const last = Object.keys(p)
      .map(Number)
      .filter((c) => c > 1)
      .sort((a, b) => b - a)[0];
    return `Точка А ${p[1] ?? 0}/${SHOTS.length}${last ? ` · день ${last}: ${p[last]}/${SHOTS.length}` : ''}`;
  };

  return (
    <Screen header={<Header title="Make Over" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Text style={font.h2}>{data.stream.name}</Text>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={font.title}>{data.start ? `Старт ${formatDayMonth(data.start)}` : 'Дата старта не назначена'}</Text>
                <Small style={{ fontSize: 12 }}>
                  {data.day === null ? 'С этой даты считаются дни плана WOW 14 и контрольные дни 14, 30, 60, 90' : `Сегодня день ${data.day}`}
                </Small>
              </View>
              <LinkButton
                title={picking ? 'Отмена' : data.start ? 'Изменить' : 'Назначить'}
                color={ACCENT}
                onPress={() => {
                  setDate(data.start ?? todayKey());
                  setPicking(!picking);
                }}
              />
            </View>
            {picking ? (
              <>
                <DayPicker value={date} onChange={setDate} />
                <Button title={`Старт ${formatDayMonth(date)}`} variant="blue" onPress={() => void saveStart(date)} />
                {data.start ? <LinkButton title="Убрать дату старта" color={colors.red} onPress={() => void saveStart(null)} /> : null}
              </>
            ) : null}
          </Card>
          <Card style={{ paddingVertical: 0 }}>
            <RowLink
              title="План WOW 14"
              subtitle={data.planCustom ? 'свой план потока' : 'стандартный план VECTOR PRO'}
              onPress={() => router.push({ pathname: '/mod/makeover-plan/[id]', params: { id } })}
            />
          </Card>

          <Caption>Участники</Caption>
          {!data.rows.length ? <EmptyState title="В потоке пока нет участников" /> : null}
          {data.rows.map((r) => {
            const s = seasonById(r.season);
            return (
              <Pressable key={r.membershipId} onPress={() => router.push({ pathname: '/mod/member/[id]', params: { id: r.membershipId, tab: 'makeover' } })}>
                <Card style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Avatar name={r.name} size={36} uri={r.avatarUrl} />
                    <View style={{ flex: 1 }}>
                      <Text style={[font.title, { fontSize: 15 }]} numberOfLines={1}>
                        {r.name}
                      </Text>
                      <Small style={{ fontSize: 12 }}>{r.consent ? photosLabel(r.photos) : 'нет согласия на фото'}</Small>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={{ color: r.index ? colors.purple : colors.textMuted, fontWeight: '800', fontSize: 16 }}>{r.index ? r.index.value : '—'}</Text>
                      <Small style={{ fontSize: 10 }}>индекс</Small>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {s ? <Tag label={s.name + (r.seasonConfirmed ? '' : ' ?')} color={r.seasonConfirmed ? colors.green : colors.orange} /> : <Tag label="цветотип —" color={colors.textSecondary} />}
                    <View style={{ flex: 1 }}>
                      <ProgressBar value={r.plan.total ? r.plan.done / r.plan.total : 0} color={ACCENT} />
                    </View>
                    <Small style={{ fontSize: 11 }}>
                      {r.plan.done}/{r.plan.total}
                    </Small>
                  </View>
                </Card>
              </Pressable>
            );
          })}
          <Small style={{ fontSize: 11 }}>«?» — цветотип по тесту участника, ещё не подтверждён. Фото открываются в досье — вкладка Make Over.</Small>
        </>
      ) : null}
    </Screen>
  );
}
