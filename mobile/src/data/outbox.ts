/**
 * Очередь отправки — работа без интернета.
 * Каждое действие участника сразу видно на экране и попадает в очередь на телефоне (переживает перезапуск).
 * Очередь отправляется по порядку, как только есть связь; повторная отправка безопасна — сервер принимает
 * идентификаторы от приложения и «последнее значение побеждает».
 * Нет связи или сервер недоступен — ждём и пробуем снова. Сервер отказал (например, срок отметки прошёл) —
 * убираем действие из очереди и сообщаем.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { api, ApiError, hasSession, upload } from './api';

const KEY = 'kaktus:outbox:v1';

export type Op = {
  id: string;
  /** Действия с одинаковым ключом заменяют друг друга: важно только последнее (отметка, шаги, заявление за день) */
  key: string;
  method: 'PUT' | 'POST' | 'DELETE';
  path: string;
  body?: unknown;
  /** Голосовое: файл лежит на телефоне, загружается при отправке */
  voice?: { uri: string; mime: string };
  at: string;
};

export type OutboxStatus = { pending: number; sending: boolean; offline: boolean };

let ops: Op[] = [];
let status: OutboxStatus = { pending: 0, sending: false, offline: false };
const listeners = new Set<(s: OutboxStatus) => void>();
let loaded: Promise<void> | null = null;
let running: Promise<FlushResult> | null = null;

function emit(patch: Partial<OutboxStatus>) {
  status = { ...status, ...patch, pending: ops.length };
  listeners.forEach((l) => l(status));
}
const save = () => AsyncStorage.setItem(KEY, JSON.stringify(ops)).catch(() => {});

export function subscribe(fn: (s: OutboxStatus) => void) {
  listeners.add(fn);
  fn(status);
  return () => void listeners.delete(fn);
}
export const outboxStatus = () => status;

export function loadOutbox() {
  loaded ??= AsyncStorage.getItem(KEY)
    .then((v) => {
      ops = v ? JSON.parse(v) : [];
    })
    .catch(() => {
      ops = [];
    })
    .then(() => emit({}));
  return loaded;
}

export async function enqueue(op: Omit<Op, 'at' | 'id'>) {
  await loadOutbox();
  ops = ops.filter((o) => o.key !== op.key);
  ops.push({ ...op, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, at: new Date().toISOString() });
  emit({});
  await save();
}

/** Очистить (выход из аккаунта, удаление) — чужой очереди на телефоне быть не должно. */
export async function clearOutbox() {
  ops = [];
  emit({ offline: false });
  await AsyncStorage.removeItem(KEY).catch(() => {});
}

export type FlushResult = { sent: number; rejected: string[]; left: number };

const retryable = (e: unknown) => !(e instanceof ApiError) || e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500;

async function send(op: Op) {
  if (op.voice) {
    let blob: Blob;
    try {
      blob = await (await fetch(op.voice.uri)).blob();
    } catch {
      throw new ApiError(410, 'voice_lost', 'Голосовое заявление не нашлось на телефоне — запишите его ещё раз');
    }
    return upload(op.path, blob, op.voice.mime);
  }
  return api(op.method, op.path, op.body);
}

/** Отправить очередь. Одновременно идёт только одна отправка. */
export function flush(): Promise<FlushResult> {
  running ??= (async () => {
    await loadOutbox();
    const result: FlushResult = { sent: 0, rejected: [], left: 0 };
    if (!ops.length || !hasSession()) return { ...result, left: ops.length };
    emit({ sending: true });
    while (ops.length) {
      const op = ops[0];
      try {
        await send(op);
        result.sent++;
      } catch (e) {
        // Повтор удаления, которое уже прошло, — не ошибка
        const gone = e instanceof ApiError && e.status === 404 && op.method === 'DELETE';
        if (!gone && retryable(e)) {
          emit({ sending: false, offline: true });
          return { ...result, left: ops.length };
        }
        if (!gone) result.rejected.push(e instanceof ApiError ? e.message : 'Не удалось сохранить изменения');
      }
      ops = ops.filter((o) => o.id !== op.id);
      await save();
      emit({});
    }
    emit({ sending: false, offline: false });
    return result;
  })().finally(() => {
    running = null;
  });
  return running;
}
