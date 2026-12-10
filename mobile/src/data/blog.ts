/** «Блог»: Instagram участника — типы ответов сервера и подключение. */
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { api } from './api';

export type BlogPeriod = 'week' | 'month' | 'stream';
export type IgStatus = {
  configured: boolean;
  /** facebook — единый вход Meta через Facebook */
  login?: 'facebook' | 'instagram';
  followers?: number | null;
  connected: boolean; username: string | null; lastSyncAt: string | null; needsReconnect: boolean; lastError: string | null };
export type BlogKind = 'reel' | 'post' | 'story';
export type Followers = { count: number; delta: number | null; history: { day: string; followers: number }[] };
export type BlogMedia = {
  id: string;
  kind: BlogKind;
  permalink: string;
  publishedAt: string;
  likeCount: number | null;
  commentsCount: number | null;
  /** сторис из Instagram: просмотры и ответы (если Meta дала статистику) */
  views?: number | null;
  replies?: number | null;
  /** добавлена ссылкой — автор может убрать */
  manual?: boolean;
  commented: string[];
  liked: string[];
  notSupported: string[];
  team: { name: string; comment: boolean; like: boolean }[];
};
export type MemberBlog = {
  counts: { reels: number; posts: number; stories?: number };
  followers?: Followers | null;
  teamSize: number; supportRate: number | null; media: BlogMedia[]; instagram?: string | null };
export type FeedItem = {
  id: string;
  kind: BlogKind;
  permalink: string;
  publishedAt: string;
  author: { name: string; avatarUrl: string | null };
  myComment: boolean;
  myLike: boolean;
};
export type Feed = { items: FeedItem[]; week: { supported: number; total: number } };
export type StreamBlog = {
  configured: boolean;
  connected: number;
  /** добавили хотя бы одну публикацию за период */
  active: number;
  total: number;
  totals: { reels: number; posts: number; stories?: number; supportRate: number | null };
  members: {
    membershipId: string;
    name: string;
    avatarUrl: string | null;
    instagram: string | null;
    reels: number;
    posts: number;
    stories?: number;
    followers?: number | null;
    followersDelta?: number | null;
    teamMedia: number;
    commentsGiven: number;
    likesGiven: number;
  }[];
};

/** Вид публикации по ссылке Instagram (как на сервере): /reel/ /tv/ — рилс, /p/ — пост, /stories/ — сторис; не ссылка — null. */
export function linkKind(raw: string): BlogKind | null {
  if (/^(https?:\/\/)?((www|m)\.)?(instagram\.com|instagr\.am)\/stories\/[A-Za-z0-9._]{1,30}\/\d{5,30}/i.test(raw.trim())) return 'story';
  const m = raw.trim().match(/^(https?:\/\/)?((www|m)\.)?(instagram\.com|instagr\.am)\/(?:[^/?#]+\/)?(reels?|p|tv)\/([A-Za-z0-9_-]{5,40})/i);
  if (!m) return null;
  return m[5].toLowerCase() === 'p' ? 'post' : 'reel';
}

export const KIND = { reel: 'Рилс', post: 'Пост', story: 'Сторис' } as const;
export const PERIOD_WORD: Record<BlogPeriod, string> = { week: 'за неделю', month: 'за месяц', stream: 'за поток' };
export const PERIODS: { value: BlogPeriod; label: string }[] = [
  { value: 'week', label: 'Неделя' },
  { value: 'month', label: 'Месяц' },
  { value: 'stream', label: 'Поток' },
];

/**
 * Подключить Instagram: вход через Facebook (или Instagram) на сайте Meta, затем возврат в «Кактус».
 * Приложение — окно входа внутри приложения; браузер — переход на страницу и обратно.
 */
export async function connectInstagram(): Promise<'ok' | 'cancel' | 'error'> {
  const web = Platform.OS === 'web';
  const { url } = await api<{ url: string }>('POST', '/v1/me/instagram/connect', { return: web ? 'web' : 'app' });
  if (web) {
    window.location.assign(url);
    return 'ok';
  }
  const r = await WebBrowser.openAuthSessionAsync(url, 'kaktus://blog');
  if (r.type !== 'success') return 'cancel';
  return r.url.includes('ig=ok') ? 'ok' : 'error';
}

export const igErrorText = (reason?: string) =>
  reason === 'denied'
    ? 'Вы не дали доступ в Instagram. Попробуйте ещё раз и нажмите «Разрешить».'
    : reason === 'taken'
      ? 'Этот Instagram уже подключён к другому аккаунту «Кактуса».'
      : reason === 'noig'
        ? 'Не выбран Instagram. Подключите ещё раз и на шаге выбора отметьте свой Instagram-аккаунт.'
      : reason === 'expired'
        ? 'Ссылка устарела — нажмите «Подключить Instagram» ещё раз.'
        : 'Не получилось подключить Instagram. Проверьте, что аккаунт профессиональный («Автор») и что вас добавили в тестировщики.';
