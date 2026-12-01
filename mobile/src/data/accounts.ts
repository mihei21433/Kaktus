/**
 * Несколько аккаунтов на одном телефоне (например, тестировщик — модератор и участник).
 * Активный вход хранится как раньше (session.ts); остальные — здесь, в защищённом хранилище:
 * только ключ продления входа (refresh), без кодов. Переключение — без ввода кода.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type SavedAccount = {
  /** id пользователя на сервере */
  id: string;
  name: string;
  /** «Модератор», «Тренер», «Участник · Поток «Весна»» */
  role: string;
  avatarUrl?: string | null;
  refreshToken: string;
  savedAt: string;
};

const KEY = 'kaktus.accounts';
const MAX = 5;

export async function loadAccounts(): Promise<SavedAccount[]> {
  try {
    const raw = Platform.OS === 'web' ? await AsyncStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY);
    return raw ? (JSON.parse(raw) as SavedAccount[]) : [];
  } catch {
    return [];
  }
}

async function save(list: SavedAccount[]) {
  try {
    const raw = JSON.stringify(list.slice(0, MAX));
    if (Platform.OS === 'web') await AsyncStorage.setItem(KEY, raw);
    else await SecureStore.setItemAsync(KEY, raw);
  } catch {
    // хранилище недоступно — аккаунт не запомнится, войти можно по коду
  }
}

/** Запомнить аккаунт (заменяет прежнюю запись того же пользователя). */
export async function rememberAccount(a: SavedAccount) {
  const list = (await loadAccounts()).filter((x) => x.id !== a.id);
  await save([a, ...list]);
}

/** Забыть аккаунт на этом телефоне. Возвращает запись (чтобы при желании завершить вход на сервере). */
export async function forgetAccount(id: string): Promise<SavedAccount | undefined> {
  const list = await loadAccounts();
  const found = list.find((x) => x.id === id);
  await save(list.filter((x) => x.id !== id));
  return found;
}
