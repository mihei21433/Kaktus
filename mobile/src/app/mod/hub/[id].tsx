/** Экран потока: день программы, кто как идёт, «Сегодня» и все разделы потока плитками. */
import { router, useLocalSearchParams } from 'expo-router';

import { StreamHub } from '@/components/stream-tiles';
import { Stream } from '@/data/types';
import { useQuery } from '@/data/mod';
import { Header, Screen } from '@/ui';

export default function StreamHubScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const stream = useQuery<Stream>(`/v1/mod/streams/${id}`);
  return (
    <Screen header={<Header title={stream.data?.name ?? 'Поток'} onBack={() => router.back()} />}>
      <StreamHub id={id} />
    </Screen>
  );
}
