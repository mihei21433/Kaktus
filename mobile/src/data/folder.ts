/**
 * Папка VP: разделы с полезной информацией программы (видение, принципы, правила…).
 * Текст хранится на сервере; последняя загруженная версия сохраняется на телефоне — папка открывается и без интернета.
 * Менять могут тренер и владелец (canEdit приходит с сервера).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { api, ApiError } from './api';

export type FolderSection = { id: string; title: string; body: string };
export type Folder = { canEdit: boolean; number?: number; sections: FolderSection[] };

/** Подставляет номер потока вместо меток {N}, {N+1}, {N+2}, {N-1}. Без номера текст не меняется. */
export function vpFill(text: string, n: number | undefined): string {
  if (n == null) return text;
  return text.replace(/\{N(?:\s*([+-])\s*(\d+))?\}/g, (_, sign: string | undefined, d: string | undefined) =>
    String(sign ? n + (sign === '+' ? 1 : -1) * Number(d) : n),
  );
}

const KEY = 'kaktus.vp-folder.v1';
let memory: Folder | null = null;

async function remember(f: Folder) {
  memory = f;
  await AsyncStorage.setItem(KEY, JSON.stringify(f)).catch(() => {});
}

async function cached(): Promise<Folder | null> {
  if (memory) return memory;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    memory = raw ? (JSON.parse(raw) as Folder) : null;
  } catch {
    memory = null;
  }
  return memory;
}

/** Папка: сразу из памяти телефона, затем свежая с сервера. */
export function useFolder() {
  const [data, setData] = useState<Folder | null>(memory);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const c = await cached();
    if (c) setData(c);
    try {
      const f = await api<Folder>('GET', '/v1/folder');
      await remember(f);
      setData(f);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Нет связи — показана сохранённая версия');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { data, error, reload, setData };
}

/** Изменения (только тренер и владелец). Каждый запрос возвращает папку целиком. */
export const folderApi = {
  async save(id: string | null, title: string, body: string): Promise<Folder & { id?: string }> {
    const f = id ? await api<Folder>('PUT', `/v1/folder/sections/${id}`, { title, body }) : await api<Folder & { id: string }>('POST', '/v1/folder/sections', { title, body });
    await remember(f);
    return f;
  },
  async remove(id: string): Promise<Folder> {
    const f = await api<Folder>('DELETE', `/v1/folder/sections/${id}`);
    await remember(f);
    return f;
  },
  async move(id: string, dir: 'up' | 'down'): Promise<Folder> {
    const f = await api<Folder>('POST', `/v1/folder/sections/${id}/move`, { dir });
    await remember(f);
    return f;
  },
};
