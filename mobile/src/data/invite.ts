/** Код потока из ссылки-приглашения (QR): запоминаем, пока человек проходит документы и регистрацию. */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'kaktus:invite-code';
let cached: string | null | undefined;

export async function setInviteCode(code: string) {
  cached = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || null;
  if (cached) await AsyncStorage.setItem(KEY, cached).catch(() => {});
}

export async function getInviteCode(): Promise<string | null> {
  if (cached !== undefined) return cached;
  cached = await AsyncStorage.getItem(KEY).catch(() => null);
  return cached;
}

export async function clearInviteCode() {
  cached = null;
  await AsyncStorage.removeItem(KEY).catch(() => {});
}
