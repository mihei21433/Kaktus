/** Событие календаря потока — добавить или изменить. Только тренер и владелец. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { DayPicker, eventWhen } from '@/components/vp-calendar';
import { ApiError } from '@/data/api';
import { CalendarEvent, calendarApi, cachedEvent, EventKind, KIND_ORDER, KINDS } from '@/data/calendar';
import { diffDays, todayKey } from '@/lib/date';
import { colors } from '@/theme';
import { Button, Caption, Field, Header, Screen, Small, Toggle } from '@/ui';

export default function CalendarEditScreen() {
  const { streamId, id, date } = useLocalSearchParams<{ streamId: string; id?: string; date?: string }>();
  const event = id ? cachedEvent(streamId, id) : undefined;
  return <Editor key={event?.id ?? 'new'} streamId={streamId} event={event} date={date} />;
}

function Editor({ streamId, event, date }: { streamId: string; event?: CalendarEvent; date?: string }) {
  const [kind, setKind] = useState<EventKind>(event?.kind ?? 'startup');
  const [title, setTitle] = useState(event?.title ?? KINDS.startup.label);
  const [start, setStart] = useState(event?.startDate ?? date ?? todayKey());
  const [multi, setMulti] = useState(!!event && event.endDate !== event.startDate);
  const [end, setEnd] = useState(event?.endDate ?? date ?? todayKey());
  const [time, setTime] = useState(event?.time ?? (event ? '' : '06:00'));
  const [description, setDescription] = useState(event?.description ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const endDate = multi ? (end < start ? start : end) : start;
  const tooLong = multi && diffDays(endDate, start) >= 31;

  const pickKind = (k: EventKind) => {
    // название по умолчанию меняем вместе с видом, если его не переписали руками
    if (!title.trim() || title === KINDS[kind].label) setTitle(KINDS[k].label);
    if (k === 'weekend' || k === 'vector') setMulti(true);
    setKind(k);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await calendarApi.save(streamId, { kind, title: title.trim(), startDate: start, endDate, time: time.trim(), description: description.trim() }, event?.id);
      router.back();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Нет связи — событие не сохранено');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      header={<Header title={event ? 'Изменить событие' : 'Новое событие'} backLabel="Отмена" onBack={() => router.back()} />}
      footer={
        <>
          {error ? <Small color={colors.red}>{error}</Small> : null}
          <Button title={busy ? 'Сохраняем…' : 'Сохранить'} disabled={busy || !title.trim() || tooLong} onPress={save} />
        </>
      }>
      <Caption>Вид события</Caption>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {KIND_ORDER.map((k) => {
          const on = k === kind;
          return (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => pickKind(k)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: on ? colors.green : colors.border,
                backgroundColor: on ? colors.greenDim : colors.card,
              }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: KINDS[k].color }} />
              <Text style={{ color: colors.text, fontSize: 13 }}>{KINDS[k].label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Field label="Название" value={title} onChangeText={setTitle} maxLength={80} placeholder="Например: Ночная охота" />

      <Caption>{multi ? 'Первый день' : 'День'}</Caption>
      <DayPicker value={start} onChange={setStart} />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.text, fontSize: 15 }}>Несколько дней</Text>
        <Toggle value={multi} onChange={setMulti} />
      </View>
      {multi ? (
        <>
          <Caption>Последний день</Caption>
          <DayPicker value={endDate} onChange={setEnd} min={start} />
        </>
      ) : null}
      <Small color={tooLong ? colors.red : undefined}>{tooLong ? 'Событие может длиться не больше 31 дня' : eventWhen({ startDate: start, endDate })}</Small>

      <Field label="Время" value={time} onChangeText={setTime} maxLength={40} placeholder="06:00 или 19:00–21:00 — можно не заполнять" />
      <Field
        label="Описание"
        value={description}
        onChangeText={setDescription}
        maxLength={2000}
        multiline
        placeholder="Где встреча, ссылка, что подготовить — увидят участники"
      />
    </Screen>
  );
}
