/**
 * Календарь мероприятий потока. У каждого потока свои даты, виды событий у всех одинаковые.
 * Последняя загруженная версия хранится на телефоне — календарь открывается и без интернета.
 * Добавлять и менять события может вся команда потока, удалять — тренер и владелец (canEdit и canDelete приходят с сервера).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { api, ApiError } from './api';

export type EventKind = 'startup' | 'trainer' | 'buddy' | 'family' | 'weekend' | 'vector' | 'farewell' | 'special';
export type CalendarEvent = {
  id: string;
  kind: EventKind;
  title: string;
  startDate: string;
  endDate: string;
  time: string;
  description: string;
};
export type Calendar = { streamId: string; streamName: string; canEdit: boolean; canDelete?: boolean; events: CalendarEvent[] };
export type EventInput = Omit<CalendarEvent, 'id'>;

/** Виды событий: подпись в клетке, полное название по умолчанию и цвет. */
export const KINDS: Record<EventKind, { label: string; short: string; color: string }> = {
  startup: { label: 'Встреча по стартапу', short: 'Стартап', color: '#F06FA8' },
  trainer: { label: 'Встреча с тренером', short: 'Тренер', color: '#9AA6B2' },
  buddy: { label: 'День бадди', short: 'День бадди', color: '#A98BF5' },
  family: { label: 'День семьи', short: 'День семьи', color: '#FF8A8A' },
  weekend: { label: 'Weekend', short: 'Weekend', color: '#D2A679' },
  vector: { label: 'Vector', short: 'Vector', color: '#5B8DEF' },
  farewell: { label: 'Проводы', short: 'Проводы', color: '#FF9F4A' },
  special: { label: 'Особое событие', short: 'Событие', color: '#4FC3F7' },
};
export const KIND_ORDER: EventKind[] = ['startup', 'trainer', 'buddy', 'family', 'weekend', 'vector', 'farewell', 'special'];

const path = (streamId?: string) => (streamId ? `/v1/mod/streams/${streamId}/calendar` : '/v1/calendar');
const key = (streamId?: string) => `kaktus.calendar.v1.${streamId ?? 'mine'}`;
const memory = new Map<string, Calendar>();

export async function remember(c: Calendar, streamId?: string) {
  memory.set(key(streamId), c);
  await AsyncStorage.setItem(key(streamId), JSON.stringify(c)).catch(() => {});
}

async function cached(streamId?: string): Promise<Calendar | null> {
  const k = key(streamId);
  if (memory.has(k)) return memory.get(k)!;
  try {
    const raw = await AsyncStorage.getItem(k);
    if (raw) memory.set(k, JSON.parse(raw) as Calendar);
  } catch {}
  return memory.get(k) ?? null;
}

/** Календарь: участник — своего потока, команда — указанного. Сначала из памяти, затем с сервера. */
export function useCalendar(streamId?: string) {
  const [data, setData] = useState<Calendar | null>(memory.get(key(streamId)) ?? null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const c = await cached(streamId);
    if (c) setData(c);
    try {
      const f = await api<Calendar>('GET', path(streamId));
      await remember(f, streamId);
      setData(f);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Нет связи — показана сохранённая версия');
    }
  }, [streamId]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  /** Показать новую версию календаря сразу (например, после переноса события) и сохранить её на телефоне. */
  const apply = useCallback(
    (c: Calendar) => {
      setData(c);
      void remember(c, streamId);
    },
    [streamId],
  );

  return { data, error, reload, apply };
}

/** Найти событие в сохранённом календаре (для экрана правки). */
export function cachedEvent(streamId: string, id: string): CalendarEvent | undefined {
  return memory.get(key(streamId))?.events.find((e) => e.id === id) ?? memory.get(key())?.events.find((e) => e.id === id);
}

/** Правки — только тренер и владелец. После правки обновляем обе копии: командную и участника. */
export const calendarApi = {
  async save(streamId: string, input: EventInput, id?: string) {
    const c = id ? await api<Calendar>('PUT', `/v1/mod/calendar/${id}`, input) : await api<Calendar>('POST', path(streamId), input);
    await remember(c, streamId);
    return c;
  },
  /** Образец программы: сколько событий и до какого дня, если I Weekend начнётся в start. */
  program(streamId: string, start: string) {
    return api<{ count: number; startDate: string; endDate: string; weekday: number; sample: string[] }>('GET', `${path(streamId)}/program?start=${start}`);
  },
  async insertProgram(streamId: string, startDate: string, mode: 'add' | 'replace') {
    const c = await api<Calendar>('POST', `${path(streamId)}/program`, { startDate, mode });
    await remember(c, streamId);
    return c;
  },
  /** Вернуть календарь к прежнему виду (отмена вставки программы). */
  async restore(streamId: string, events: CalendarEvent[]) {
    const c = await api<Calendar>('PUT', path(streamId), { events: events.map(({ id: _id, ...e }) => e) });
    await remember(c, streamId);
    return c;
  },
  async remove(streamId: string, id: string) {
    const c = await api<Calendar>('DELETE', `/v1/mod/calendar/${id}`);
    await remember(c, streamId);
    return c;
  },
};
