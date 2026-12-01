/** «Индекс здоровья» или «Экспорт» с главной модератора: выбрать поток. */
import { router, useLocalSearchParams } from 'expo-router';

import { LoadState } from '@/components/mod-ui';
import { exportStream, Overview, useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { Card, Header, RowLink, Screen, Small } from '@/ui';

export default function HealthPickStream() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { showError } = useApp();
  const exporting = mode === 'export';
  const { data, error, loading, reload } = useQuery<Overview>('/v1/mod/overview');
  const pick = (id: string) =>
    exporting
      ? exportStream(id).catch((e) => showError(e instanceof Error ? e.message : 'Не удалось выгрузить'))
      : router.replace({ pathname: '/mod/health/[id]', params: { id } });
  return (
    <Screen header={<Header title={exporting ? 'Экспорт в Excel' : 'Индекс здоровья'} onBack={() => router.back()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      <Small>Выберите поток</Small>
      {exporting ? (
        <Small style={{ fontSize: 12 }}>
          Файл Excel: участники, задачи, шаги, физнормативы, заявления, анализы и индекс здоровья. В нём сведения о здоровье — храните файл
          бережно и не пересылайте посторонним. Выгрузка записывается в журнал доступа участников.
        </Small>
      ) : null}
      {data?.streams.map((s) => (
        <Card key={s.id} style={{ paddingVertical: 0 }}>
          <RowLink title={s.name} subtitle={`${s.members} участн.`} onPress={() => void pick(s.id)} />
        </Card>
      ))}
    </Screen>
  );
}
