/**
 * «Кому написать сегодня» — помощник команды без ИИ: правила по отметкам участников.
 * Отметка «Связались» убирает человека из списка на два дня и видна всей команде.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AttentionRow } from '@/components/attention';
import { LoadState } from '@/components/mod-ui';
import { api, ApiError } from '@/data/api';
import { Attention, AttentionItem, useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { Caption, EmptyState, Header, Screen, Small } from '@/ui';
import { colors } from '@/theme';

export default function AttentionScreen() {
  const { streamId } = useLocalSearchParams<{ streamId?: string }>();
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<Attention>(`/v1/mod/attention${streamId ? `?streamId=${streamId}` : ''}`);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const streams = new Set([...(data?.items ?? []), ...(data?.praise ?? []), ...(data?.contacted ?? [])].map((i) => i.streamId));

  const contacted = async (i: AttentionItem) => {
    setHidden((h) => new Set(h).add(i.membershipId));
    try {
      await api('POST', `/v1/mod/members/${i.membershipId}/contacted`);
      await reload();
    } catch (e) {
      setHidden((h) => {
        const n = new Set(h);
        n.delete(i.membershipId);
        return n;
      });
      showError(e instanceof ApiError ? e.message : 'Не удалось отметить');
    }
  };
  const items = data?.items.filter((i) => !hidden.has(i.membershipId)) ?? [];
  const praise = data?.praise.filter((i) => !hidden.has(i.membershipId)) ?? [];

  return (
    <Screen header={<Header title="Кому написать" onBack={() => router.back()} />}>
      <Small>
        Подсказки по отметкам участников: молчание, пропуски заявлений, шаги ниже порога, невыполненные задачи, несданные анализы и незаполненные
        обязательные цели. Значения анализов здесь не показываются.
      </Small>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data && !items.length ? <EmptyState title="Сегодня писать некому" text="Все участники в ритме. Загляните завтра." /> : null}
      {items.map((i) => (
        <AttentionRow key={i.membershipId} item={i} showStream={streams.size > 1} onContacted={() => contacted(i)} />
      ))}
      {praise.length ? <Caption color={colors.green}>Можно похвалить</Caption> : null}
      {praise.map((i) => (
        <AttentionRow key={i.membershipId} item={i} showStream={streams.size > 1} onContacted={() => contacted(i)} />
      ))}
      {data?.contacted.length ? <Caption>Уже связались</Caption> : null}
      {data?.contacted.map((i) => (
        <AttentionRow key={i.membershipId} item={i} showStream={streams.size > 1} />
      ))}
    </Screen>
  );
}
