/** «Индекс здоровья» с главной модератора: выбрать поток. */
import { router } from 'expo-router';

import { LoadState } from '@/components/mod-ui';
import { Overview, useQuery } from '@/data/mod';
import { Card, Header, RowLink, Screen, Small } from '@/ui';

export default function HealthPickStream() {
  const { data, error, loading, reload } = useQuery<Overview>('/v1/mod/overview');
  return (
    <Screen header={<Header title="Индекс здоровья" onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      <Small>Выберите поток</Small>
      {data?.streams.map((s) => (
        <Card key={s.id} style={{ paddingVertical: 0 }}>
          <RowLink title={s.name} subtitle={`${s.members} участн.`} onPress={() => router.replace({ pathname: '/mod/health/[id]', params: { id: s.id } })} />
        </Card>
      ))}
    </Screen>
  );
}
