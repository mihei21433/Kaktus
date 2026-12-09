/**
 * Физнормативы потока. Первая строка — «Шаги в день» (порог шагов потока): её нельзя удалить или переименовать.
 * Остальные — название, единица и норма; у старых нормативов сохраняется id, чтобы не терять результаты.
 */
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { api, ApiError } from '@/data/api';
import { FitnessNorm } from '@/data/types';
import { useApp } from '@/data/store';
import { Button, Card, LinkButton, Small, ui } from '@/ui';
import { colors } from '@/theme';

type Row = { id?: string; name: string; unit: string; norm: string };
const MAX = 8;

const toRows = (norms: FitnessNorm[]): Row[] => norms.map((n) => ({ id: n.id, name: n.name, unit: n.unit, norm: String(n.norm) }));

const input = {
  height: 40,
  color: colors.text,
  backgroundColor: colors.input,
  borderRadius: 10,
  paddingHorizontal: 10,
  borderWidth: 1,
  borderColor: colors.border,
} as const;

const isSteps = (name: string) => /^шаг/i.test(name.trim());

export function FitnessNormsCard({
  streamId,
  norms,
  stepsThreshold,
  onSaved,
  canRemove = true,
}: {
  streamId: string;
  norms: FitnessNorm[];
  stepsThreshold: number;
  onSaved: () => Promise<void>;
  /** Удалять сохранённые нормативы — тренер и координатор; модератор убирает только ещё не сохранённые строки */
  canRemove?: boolean;
}) {
  const { showError } = useApp();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [steps, setSteps] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = rows ?? toRows(norms);
  const stepsValue = steps ?? String(stepsThreshold);
  const normsDirty = rows !== null && JSON.stringify(rows) !== JSON.stringify(toRows(norms));
  const stepsDirty = steps !== null && steps !== String(stepsThreshold);
  const dirty = normsDirty || stepsDirty;
  const valid = Number(stepsValue) > 0 && list.every((r) => r.name.trim() && !isSteps(r.name) && Number(r.norm.replace(',', '.')) > 0);

  const set = (i: number, patch: Partial<Row>) => setRows(list.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async () => {
    setBusy(true);
    try {
      if (stepsDirty) await api('PATCH', `/v1/mod/streams/${streamId}`, { stepsThreshold: Number(stepsValue) });
      if (normsDirty)
        await api('PUT', `/v1/mod/streams/${streamId}/norms`, {
          norms: list.map((r) => ({ id: r.id, name: r.name.trim(), unit: r.unit.trim(), norm: Number(r.norm.replace(',', '.')) })),
        });
      await onSaved();
      setRows(null);
      setSteps(null);
    } catch (e) {
      showError(e instanceof ApiError ? e.message : 'Не удалось сохранить нормативы');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ gap: 6 }}>
        <View style={[input, { justifyContent: 'center', opacity: 0.85 }]}>
          <Small color={colors.text} style={{ fontSize: 15 }}>
            Шаги в день
          </Small>
        </View>
        <View style={ui.row}>
          <Small style={{ fontSize: 12 }}>Норма</Small>
          <TextInput
            value={stepsValue}
            onChangeText={(v) => setSteps(v.replace(/\D/g, '').slice(0, 6))}
            keyboardType="number-pad"
            placeholder="10000"
            placeholderTextColor={colors.textMuted}
            style={[input, { width: 90, color: Number(stepsValue) > 0 ? colors.text : colors.red }]}
          />
          <View style={[input, { flex: 1, minWidth: 0, justifyContent: 'center' }]}>
            <Small style={{ fontSize: 14 }}>шагов, каждый день</Small>
          </View>
        </View>
      </View>
      {list.map((r, i) => (
        <View key={r.id ?? `new-${i}`} style={{ gap: 6 }}>
          <View style={ui.row}>
            <TextInput
              value={r.name}
              onChangeText={(v) => set(i, { name: v.slice(0, 40) })}
              placeholder="Название, например «Отжимания»"
              placeholderTextColor={colors.textMuted}
              style={[input, { flex: 1, minWidth: 0 }]}
            />
            {canRemove || !r.id ? <LinkButton title="Удалить" color={colors.red} onPress={() => setRows(list.filter((_, j) => j !== i))} /> : null}
          </View>
          {isSteps(r.name) ? (
            <Small style={{ fontSize: 12 }} color={colors.red}>
              Шаги уже есть первой строкой — удалите этот норматив.
            </Small>
          ) : null}
          <View style={ui.row}>
            <Small style={{ fontSize: 12 }}>Норма</Small>
            <TextInput
              value={r.norm}
              onChangeText={(v) => set(i, { norm: v.replace(/[^\d.,]/g, '').slice(0, 7) })}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={colors.textMuted}
              style={[input, { width: 90, color: Number(r.norm.replace(',', '.')) > 0 ? colors.text : colors.red }]}
            />
            <TextInput
              value={r.unit}
              onChangeText={(v) => set(i, { unit: v.slice(0, 12) })}
              placeholder="раз, сек, км"
              placeholderTextColor={colors.textMuted}
              style={[input, { flex: 1, minWidth: 0 }]}
            />
          </View>
        </View>
      ))}
      {list.length < MAX ? (
        <LinkButton title="+ Добавить норматив" color={colors.blue} onPress={() => setRows([...list, { name: '', unit: '', norm: '' }])} />
      ) : null}
      {dirty ? (
        <View style={ui.row}>
          <Button
            title="Отменить"
            variant="secondary"
            small
            style={{ flex: 1 }}
            onPress={() => {
              setRows(null);
              setSteps(null);
            }}
          />
          <Button
            title={busy ? 'Сохраняем…' : valid ? 'Сохранить' : list.some((r) => isSteps(r.name)) ? 'Удалите лишние «Шаги»' : 'Заполните название и норму'}
            variant="blue"
            small
            style={{ flex: 2 }}
            disabled={!valid || busy}
            onPress={save}
          />
        </View>
      ) : null}
      <Small style={{ fontSize: 12 }}>
        Шаги участник отмечает каждый день: если меньше нормы, день помечается «шаги ниже нормы» — это видно в подсказках и в списке «Кому
        написать». Остальные нормативы — проверки формы: участник вносит результат на экране «Шаги», балл — результат к норме (не больше
        100%), он входит в индекс здоровья. Если удалить норматив, внесённые результаты сохранятся, но в индексе он учитываться не будет.
      </Small>
    </Card>
  );
}
