/** Настройка утренней сводки команде: вкл/выкл и время (по Казахстану). */
import { useState } from 'react';
import { Text, View } from 'react-native';

import { api, ApiError } from '@/data/api';
import { useApp } from '@/data/store';
import { Card, Chip, Small, Toggle, ui } from '@/ui';
import { colors } from '@/theme';

const TIMES = ['07:00', '08:00', '09:00', '10:00', '12:00'];

export function DigestCard() {
  const { state, actions, showError } = useApp();
  const saved = state.account?.digest ?? { enabled: true, time: '09:00' };
  const [local, setLocal] = useState<typeof saved | null>(null);
  const d = local ?? saved;

  const save = async (patch: Partial<typeof saved>) => {
    const next = { ...d, ...patch };
    setLocal(next);
    try {
      await api('PATCH', '/v1/mod/digest', patch);
      await actions.refresh();
      setLocal(null);
    } catch (e) {
      setLocal(null);
      showError(e instanceof ApiError ? e.message : 'Не удалось сохранить');
    }
  };

  return (
    <Card style={{ gap: 10 }}>
      <View style={[ui.row, { justifyContent: 'space-between' }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 15 }}>Уведомление каждое утро</Text>
          <Small style={{ fontSize: 12 }}>{d.enabled ? `в ${d.time}: кому написать, кого похвалить, сколько заявок` : 'выключено'}</Small>
        </View>
        <Toggle value={d.enabled} onChange={(v) => save({ enabled: v })} />
      </View>
      {d.enabled ? (
        <View style={ui.wrap}>
          {TIMES.map((t) => (
            <Chip key={t} label={t} selected={d.time === t} color={colors.blue} onPress={() => save({ time: t })} />
          ))}
        </View>
      ) : null}
      <Small style={{ fontSize: 12 }}>Приходит, только если есть кому написать или есть заявки. В тексте — только числа, без имён и данных о здоровье.</Small>
    </Card>
  );
}
