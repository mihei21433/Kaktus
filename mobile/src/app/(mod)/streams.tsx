import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Avatar, LoadState } from '@/components/mod-ui';
import { api } from '@/data/api';
import { AttentionSummary } from '@/components/attention';
import { Attention, MemberRow, Overview, ROLE_LABEL, useQuery } from '@/data/mod';
import { ActionTile, NewStreamTile, StreamHub, StreamTile, TileGrid } from '@/components/stream-tiles';
import { useApp } from '@/data/store';
import { formatDayMonth, plural, todayKey } from '@/lib/date';
import { Caption, Card, Field, Header, Ionicons, RowLink, Screen, Small, Tag } from '@/ui';
import { colors, font } from '@/theme';

export default function StreamsScreen() {
  const { data, error, loading, reload } = useQuery<Overview>('/v1/mod/overview');
  const attention = useQuery<Attention>('/v1/mod/attention');
  const [search, setSearch] = useState('');
  const { state } = useApp();
  const staff = !!state.account?.platformRole;
  const searching = !!search.trim();
  // У модератора и координатора с одним потоком сразу открыт его поток — без лишнего списка
  const single = data && !staff && data.streams.length === 1 ? data.streams[0] : null;
  const firstName = (state.profile.name || '').trim().split(/\s+/)[0];

  return (
    <Screen
      inTabs
      header={<Header title={single ? single.name : 'Потоки'} rightIcon={staff ? 'add' : undefined} rightColor={colors.blue} onRight={staff ? () => router.push('/mod/stream-new') : undefined} />}>
      <Field value={search} onChangeText={setSearch} placeholder={single ? 'Поиск участника' : 'Поиск по потокам и участникам'} focusColor={colors.blue} />
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data && searching ? <SearchResults overview={data} query={search.trim().toLowerCase()} /> : null}
      {single && !searching ? (
        <StreamHub
          id={single.id}
          greeting={
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Small style={{ fontSize: 13 }}>{formatDayMonth(todayKey())}</Small>
                <Text style={font.h1} numberOfLines={1}>
                  {firstName ? `Привет, ${firstName}` : 'Привет!'}
                </Text>
              </View>
              <Tag label={(ROLE_LABEL[single.myRole] ?? 'Модератор').toUpperCase()} color={colors.blue} />
            </View>
          }
        />
      ) : null}
      {data && !single && !searching ? (
        <>
          <AttentionSummary data={attention.data} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Caption>Активные потоки</Caption>
            {data.streams.length ? (
              <Small style={{ fontSize: 12 }}>
                {data.streams.length} {plural(data.streams.length, ['поток', 'потока', 'потоков'])} · {data.totals.members}{' '}
                {plural(data.totals.members, ['участник', 'участника', 'участников'])}
              </Small>
            ) : null}
          </View>
          {data.streams.length === 0 && !staff ? (
            <Card style={{ gap: 8, alignItems: 'center', paddingVertical: 24 }}>
              <Text style={font.title}>Потоков пока нет</Text>
              <Small style={{ textAlign: 'center' }}>Вас ещё не добавили в команду потока. Попросите тренера или координатора.</Small>
            </Card>
          ) : (
            <TileGrid cols={2}>{[...data.streams.map((st) => <StreamTile key={st.id} s={st} />), ...(staff ? [<NewStreamTile key="new" />] : [])]}</TileGrid>
          )}
          {data.streams.length ? (
            <>
              <Caption>Быстрые действия</Caption>
              <TileGrid cols={staff ? 4 : 3} gap={8}>
                {[
                  <ActionTile key="s" icon="stats-chart-outline" color={colors.blue} dim="#14263A" title="Сводка" onPress={() => router.push('/mod/summary')} />,
                  <ActionTile
                    key="h"
                    icon="pulse-outline"
                    color={colors.green}
                    dim={colors.greenDim}
                    title="Индекс здоровья"
                    onPress={() => router.push('/mod/health')}
                  />,
                  <ActionTile key="e" icon="download-outline" color={colors.teal} dim={colors.tealDim} title="Экспорт" onPress={() => router.push({ pathname: '/mod/health', params: { mode: 'export' } })} />,
                  ...(staff ? [<ActionTile key="a" icon="archive-outline" color={colors.textSecondary} dim={colors.cardAlt} title="Архив" onPress={() => router.push('/mod/archive')} />] : []),
                ]}
              </TileGrid>
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

/** Поиск по названиям потоков и именам участников. */
function SearchResults({ overview, query }: { overview: Overview; query: string }) {
  const streams = overview.streams.filter((s) => s.name.toLowerCase().includes(query) || s.code.toLowerCase().includes(query));
  // Участников загружаем один раз на набор потоков, фильтруем на телефоне
  const [all, setAll] = useState<{ row: MemberRow; stream: string }[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list: { row: MemberRow; stream: string }[] = [];
      for (const s of overview.streams) {
        const rows = await api<MemberRow[]>('GET', `/v1/mod/streams/${s.id}/members`).catch(() => [] as MemberRow[]);
        for (const r of rows) list.push({ row: r, stream: s.name });
      }
      if (!cancelled) setAll(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [overview.streams]);
  const people = all ? all.filter((p) => p.row.name.toLowerCase().includes(query)) : null;

  return (
    <>
      <Caption>Участники</Caption>
      {people === null ? <Small>Ищем…</Small> : null}
      {people?.length === 0 ? <Small>Никого не нашли</Small> : null}
      {people?.map(({ row, stream }) => (
        <Pressable key={row.id} onPress={() => router.push({ pathname: '/mod/member/[id]', params: { id: row.id } })}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={row.name} size={32} uri={row.avatarUrl} />
            <View style={{ flex: 1 }}>
              <Text style={font.title}>{row.name}</Text>
              <Small style={{ fontSize: 12 }}>{stream}</Small>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </Card>
        </Pressable>
      ))}
      <Caption>Потоки</Caption>
      {streams.length === 0 ? <Small>Нет совпадений</Small> : null}
      {streams.map((s) => (
        <Card key={s.id} style={{ paddingVertical: 0 }}>
          <RowLink title={s.name} subtitle={`код ${s.code}`} onPress={() => router.push({ pathname: '/mod/hub/[id]', params: { id: s.id } })} />
        </Card>
      ))}
    </>
  );
}
