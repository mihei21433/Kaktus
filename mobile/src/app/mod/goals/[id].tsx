/** Глобальные цели потока: включить/выключить, сколько участников заполнили, своя цель, правило «свои цели участников». */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadState } from '@/components/mod-ui';
import { api, ApiError } from '@/data/api';
import { useQuery } from '@/data/mod';
import { useApp } from '@/data/store';
import { Button, Caption, Card, ConfirmDialog, Header, LinkButton, Screen, Small, Tag, Toggle, ui } from '@/ui';
import { colors } from '@/theme';

export type StreamGoal = { id: string; title: string; color: string; hint: string; enabled: boolean; required: boolean; editable: boolean; filled: number };
type GoalsView = { allowCustomGoals: boolean; total: number; goals: StreamGoal[] };

export default function StreamGoalsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { showError } = useApp();
  const { data, error, loading, reload } = useQuery<GoalsView>(`/v1/mod/streams/${id}/goals`);
  const [turningOff, setTurningOff] = useState<StreamGoal | null>(null);

  const patchGoal = async (g: StreamGoal, body: object) => {
    try {
      await api('PATCH', `/v1/mod/stream-goals/${g.id}`, body);
      await reload();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось сохранить');
    }
  };
  const setCustom = async (v: boolean) => {
    try {
      await api('PATCH', `/v1/mod/streams/${id}`, { allowCustomGoals: v });
      await reload();
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось сохранить');
    }
  };
  const open = (goal?: StreamGoal) => router.push({ pathname: '/mod/goal-edit', params: { stream: id, goal: goal?.id ?? '' } });

  return (
    <Screen header={<Header title="Глобальные цели" onBack={() => router.back()} rightIcon="add" rightColor={colors.blue} onRight={() => open()} />}>
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          <Small>Цели, которые получает каждый участник потока. Участник сам пишет, к какому результату придёт.</Small>
          {data.goals.map((g) => (
            <Card key={g.id} style={{ gap: 8, opacity: g.enabled ? 1 : 0.55 }}>
              <View style={[ui.row, { justifyContent: 'space-between' }]}>
                <Pressable onPress={() => open(g)} style={[ui.row, { flex: 1 }]} accessibilityLabel={`Изменить цель ${g.title}`}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: g.color }} />
                  <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 }}>{g.title}</Text>
                </Pressable>
                <Toggle value={g.enabled} onChange={(v) => (v ? void patchGoal(g, { enabled: true }) : setTurningOff(g))} />
              </View>
              <View style={[ui.row, { flexWrap: 'wrap' }]}>
                {g.required ? <Tag label="обязательна" color={colors.red} /> : <Tag label="по желанию" color={colors.textSecondary} />}
                {g.editable ? null : <Tag label="результат не меняется" color={colors.orange} />}
              </View>
              <View style={[ui.row, { justifyContent: 'space-between' }]}>
                <LinkButton title="Изменить" color={colors.blue} onPress={() => open(g)} />
                <Small style={{ fontSize: 12, flex: 1, textAlign: 'right' }}>Заполнили цель</Small>
                <Text style={{ color: colors.text, fontWeight: '700' }}>
                  {g.filled} из {data.total}
                </Text>
              </View>
            </Card>
          ))}
          <Button title="+ Создать цель потока" variant="blue" onPress={() => open()} />

          <Caption>Свои цели участников</Caption>
          <Card style={{ gap: 6 }}>
            <View style={[ui.row, { justifyContent: 'space-between' }]}>
              <Text style={{ color: colors.text, fontSize: 15, flex: 1 }}>Участник может создавать свои цели</Text>
              <Toggle value={data.allowCustomGoals} onChange={(v) => void setCustom(v)} />
            </View>
            <Small style={{ fontSize: 12 }}>
              Своя цель видна участнику и вам в досье. Если выключить, новые создавать нельзя, уже созданные остаются.
            </Small>
          </Card>
          <Small style={{ fontSize: 12 }}>
            Новая или снова включённая цель сразу появляется у всех участников потока. Ответы участников при выключении сохраняются.
          </Small>
        </>
      ) : null}
      <ConfirmDialog
        visible={!!turningOff}
        title={`Выключить цель «${turningOff?.title ?? ''}»?`}
        message={`Цель исчезнет у участников. ${turningOff?.filled ?? 0} из ${data?.total ?? 0} уже заполнили её — их ответы сохранятся и вернутся, если включить цель обратно.`}
        confirmLabel="Выключить"
        onCancel={() => setTurningOff(null)}
        onConfirm={() => {
          const g = turningOff!;
          setTurningOff(null);
          void patchGoal(g, { enabled: false });
        }}
      />
    </Screen>
  );
}
