/** Новая или существующая цель потока: название, цвет, подсказка участнику, обязательность, можно ли менять результат. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { api, ApiError } from '@/data/api';
import { useQuery } from '@/data/mod';
import { Button, Caption, Card, Field, Header, Screen, Small, Toggle, ui } from '@/ui';
import { colors } from '@/theme';

import type { StreamGoal } from './goals/[id]';

const PALETTE = ['#4FC879', '#F0A63A', '#3B9CFF', '#A97BFF', '#F26D6D', '#2EC4B6', '#FFD166', '#9AA6B2'];

export default function GoalEditScreen() {
  const { stream, goal } = useLocalSearchParams<{ stream: string; goal?: string }>();
  const existing = useQuery<{ goals: StreamGoal[] }>(goal ? `/v1/mod/streams/${stream}/goals` : null);
  const g = existing.data?.goals.find((x) => x.id === goal);
  if (goal && !g) {
    return (
      <Screen header={<Header title="Цель потока" backLabel="Отмена" onBack={() => router.back()} />}>
        <LoadState loading={existing.loading} error={existing.error ?? (existing.data ? 'Цель не найдена' : null)} onRetry={existing.reload} />
      </Screen>
    );
  }
  return <GoalForm key={g?.id ?? 'new'} stream={stream} goal={g} />;
}

function GoalForm({ stream, goal: g }: { stream: string; goal?: StreamGoal }) {
  const goal = g?.id;
  const [title, setTitle] = useState(g?.title ?? '');
  const [color, setColor] = useState(g?.color ?? PALETTE[3]);
  const [hint, setHint] = useState(g?.hint ?? '');
  const [required, setRequired] = useState(g?.required ?? false);
  const [editable, setEditable] = useState(g?.editable ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { title: title.trim(), color, hint: hint.trim(), required, editable };
      if (goal) await api('PATCH', `/v1/mod/stream-goals/${goal}`, body);
      else await api('POST', `/v1/mod/streams/${stream}/goals`, body);
      router.back();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  const row = (label: string, sub: string, value: boolean, set: (v: boolean) => void) => (
    <View style={[ui.row, { justifyContent: 'space-between' }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 15 }}>{label}</Text>
        <Small style={{ fontSize: 12 }}>{sub}</Small>
      </View>
      <Toggle value={value} onChange={set} />
    </View>
  );

  return (
    <Screen
      header={<Header title={goal ? 'Цель потока' : 'Новая цель потока'} backLabel="Отмена" onBack={() => router.back()} />}
      footer={<Button title={busy ? 'Сохраняем…' : 'Сохранить'} variant="blue" disabled={!title.trim() || busy} onPress={save} />}>
      <Field label="Название" value={title} onChangeText={(v) => setTitle(v.slice(0, 40))} placeholder="Например: Карьера" focusColor={colors.blue} />
      <Caption>Цвет</Caption>
      <View style={[ui.row, { flexWrap: 'wrap', gap: 10 }]}>
        {PALETTE.map((c) => (
          <Pressable
            key={c}
            onPress={() => setColor(c)}
            accessibilityLabel={`Цвет ${c}`}
            style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c, borderWidth: 3, borderColor: color === c ? colors.text : 'transparent' }}
          />
        ))}
      </View>
      <Field
        label="Подсказка участнику"
        value={hint}
        onChangeText={(v) => setHint(v.slice(0, 200))}
        placeholder="Формулируйте измеримо: должность, доход, проекты"
        multiline
        focusColor={colors.blue}
      />
      <Card style={{ gap: 14 }}>
        {row('Обязательна к заполнению', 'участник видит пометку «обязательна», пока не заполнит', required, setRequired)}
        {row('Участник может менять результат', 'если выключить, результат после первого заполнения не меняется', editable, setEditable)}
      </Card>
      {error ? <Small color={colors.red}>{error}</Small> : null}
      <Small style={{ fontSize: 12 }}>Срок цели — до конца потока. Изменения сразу видят все участники.</Small>
    </Screen>
  );
}
