/** Архив потоков: завершённые потоки команды. Открыть — настройки потока (вернуть из архива или удалить). */
import { router } from 'expo-router';

import { LoadState } from '@/components/mod-ui';
import { useQuery } from '@/data/mod';
import type { Stream } from '@/data/types';
import { formatDayMonth } from '@/lib/date';
import { Card, Header, RowLink, Screen, Small } from '@/ui';

type Archived = Stream & { members: number; archivedAt: string };

export default function ArchiveScreen() {
  const { data, error, loading, reload } = useQuery<Archived[]>('/v1/mod/streams?archived=true');
  return (
    <Screen header={<Header title="Архив потоков" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data && !data.length ? <Small>В архиве пока нет потоков.</Small> : null}
      {data?.map((s) => (
        <Card key={s.id} style={{ paddingVertical: 0 }}>
          <RowLink
            title={s.name}
            subtitle={`${s.members} участников · в архиве с ${formatDayMonth(s.archivedAt.slice(0, 10))}`}
            onPress={() => router.push({ pathname: '/mod/stream-settings/[id]', params: { id: s.id } })}
          />
        </Card>
      ))}
      <Small style={{ fontSize: 12 }}>Данные архивных потоков сохранены: досье и выгрузку в Excel можно открыть из настроек потока.</Small>
    </Screen>
  );
}
