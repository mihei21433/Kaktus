/** Редактор плана WOW 14 потока: название дня и пункты (по одному на строку). */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { errorText } from '@/data/analyses';
import { api } from '@/data/api';
import type { StreamMakeover } from '@/data/makeover';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { Button, Card, ConfirmDialog, Field, Header, LinkButton, Screen, Small } from '@/ui';
import { colors, font } from '@/theme';

const MAX_ITEMS = 8;

export default function MakeoverPlanEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useQuery<StreamMakeover>(`/v1/mod/streams/${id}/makeover`);
  if (!data) {
    return (
      <Screen header={<Header title="План WOW 14" onBack={() => router.back()} />}>
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  return <Editor key={JSON.stringify(data.plan)} streamId={id} data={data} />;
}

function Editor({ streamId, data }: { streamId: string; data: StreamMakeover }) {
  const { showError } = useApp();
  const [days, setDays] = useState(data.plan.map((d) => ({ title: d.title, items: d.items.join('\n') })));
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);

  const lines = (t: string) =>
    t
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
  const bad = days.findIndex((d) => !d.title.trim() || !lines(d.items).length || lines(d.items).length > MAX_ITEMS);

  const send = async (plan: unknown) => {
    setBusy(true);
    try {
      await api('PUT', `/v1/mod/streams/${streamId}/makeover`, { plan });
      router.back();
    } catch (e) {
      showError(errorText(e, 'Не удалось сохранить план'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      header={<Header title="План WOW 14" onBack={() => router.back()} />}
      footer={
        <Button
          title={busy ? 'Сохраняем…' : 'Сохранить план'}
          variant="blue"
          disabled={busy || bad >= 0}
          onPress={() => void send(days.map((d) => ({ title: d.title.trim(), items: lines(d.items) })))}
        />
      }>
      <Small color={colors.text}>
        План видят все участники потока «{data.stream.name}». Пункты — по одному на строку, до {MAX_ITEMS} в дне. Отметки участников по пунктам сохраняются.
      </Small>
      {bad >= 0 ? <Small color={colors.red}>День {bad + 1}: нужно название и от 1 до {MAX_ITEMS} пунктов.</Small> : null}
      {days.map((d, i) => (
        <Card key={i} style={{ gap: 8 }}>
          <Text style={[font.caption, { color: colors.blue }]}>День {i + 1}</Text>
          <Field value={d.title} maxLength={80} placeholder="Название дня" onChangeText={(t) => setDays(days.map((x, j) => (j === i ? { ...x, title: t } : x)))} />
          <Field
            value={d.items}
            multiline
            placeholder="Что сделать в этот день"
            onChangeText={(t) => setDays(days.map((x, j) => (j === i ? { ...x, items: t } : x)))}
          />
        </Card>
      ))}
      {data.planCustom ? <LinkButton title="Вернуть стандартный план" color={colors.red} onPress={() => setReset(true)} /> : null}
      <ConfirmDialog
        visible={reset}
        title="Вернуть стандартный план?"
        message="Свой план потока удалится, участники увидят стандартный WOW 14."
        confirmLabel="Вернуть"
        onCancel={() => setReset(false)}
        onConfirm={() => {
          setReset(false);
          void send(null);
        }}
      />
    </Screen>
  );
}
