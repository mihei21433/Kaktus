/** Данные кабинета модератора: типы ответов сервера и загрузчик с обновлением при возврате на экран. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { Linking, Platform } from 'react-native';

import { api, API_URL, ApiError } from './api';
import { StatementFeedback, Stream, StreamHorizon } from './types';

export type MemberLabel = 'new' | 'on_plan' | 'behind' | 'no_reports';

export type StreamRole = 'owner' | 'trainer' | 'coordinator' | 'moderator';
export type TeamRole = 'coordinator' | 'moderator';

export const ROLE_LABEL: Record<StreamRole, string> = { owner: 'Владелец', trainer: 'Тренер', coordinator: 'Координатор', moderator: 'Модератор' };
const RANK: Record<StreamRole, number> = { owner: 4, trainer: 3, coordinator: 2, moderator: 1 };
/** Убрать из команды и выдать новый код можно только тому, кто ниже по роли. */
export const canManage = (me: StreamRole, other: StreamRole) => RANK[me] > RANK[other];
/** Координаторов назначают владелец и тренеры; модераторов — все. */
/** Программу потока (сроки, цели, модули, нормативы, нормы анализов, шаблон) меняют координатор и выше. */
/** Удалять (например, свой срок целей) — тренер, координатор и владелец. Настраивать программу может вся команда. */
export const canRemove = (me: StreamRole) => RANK[me] >= RANK.coordinator;
export const canAssignCoordinator = (me: StreamRole) => RANK[me] >= RANK.trainer;

export type Trainer = { userId: string; name: string; contact: string | null; avatarUrl?: string | null; streams: number };

export type StreamSummary = Stream & {
  myRole: StreamRole;
  requireApproval: boolean;
  members: number;
  pending: number;
  counts: Record<MemberLabel, number>;
  /** Кому написать сегодня (как в «Кому написать», без отмеченных «связались») */
  write?: number;
};

export type Overview = { streams: StreamSummary[]; totals: { members: number; attention: number } };

export type RequestItem = {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  name: string;
  contact: string | null;
  avatarUrl?: string | null;
  streamName: string;
  streamCode: string;
  requestedAt: string;
  decidedAt: string | null;
};

export type MemberRow = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  blocked: boolean;
  label: MemberLabel;
  today: { done: number; total: number; steps: number | null; statement: boolean };
  taskRate: number | null;
  lastActivity: string | null;
  stepsBelow: number;
};

export type DayView = {
  date: string;
  tasks: { id: string; text: string; done: boolean; fromModerator: boolean; doneAt?: string }[];
  steps: number | null;
  /** Откуда шаги: Samsung Health, скриншот, вручную */
  stepsSource?: string | null;
  statement: { text: string; sentAt: string; kind: 'text' | 'voice'; durationSec: number | null; feedback: StatementFeedback | null } | null;
};

export type Dossier = {
  member: { id: string; name: string; contact: string | null; avatarUrl?: string | null; about: string; contract: string; blocked: boolean; status: string };
  stream: { id: string; name: string; stepsThreshold: number; durationDays: number; modules: Stream['modules']; horizons?: StreamHorizon[] };
  stats: {
    label: MemberLabel;
    dayInStream: number;
    streamDay: number;
    joinedOn: string;
    taskRate: number | null;
    avgSteps: number | null;
    stepsBelow: number;
    statementsSent: number;
    statementDays: number;
    overdue: number;
    streak: number;
    lastActivity: string | null;
  };
  days: DayView[];
  goals: { id: string; title: string; color: string; result: string; custom: boolean; progress: number }[];
  interim: { id: string; goalId: string; horizon: string; text: string; target: number | null; unit: string | null; progress: number }[];
};

export type TeamMember = { userId: string; role: StreamRole; name: string; contact: string | null; avatarUrl?: string | null; addedAt: string; isMe: boolean };
export type Team = { myRole: StreamRole; members: TeamMember[] };

export type Range = { lo?: number; hi?: number };
type Norms = { norm?: Range; female?: Range | null; male?: Range | null };
/** Показатель анализов в настройках потока: общая норма и норма потока. */
export type IndicatorNorm = {
  id: string;
  group: string;
  name: string;
  unit: string;
  bySex: boolean;
  cycle: boolean;
  off: boolean;
  changed: boolean;
  default: Norms;
  current: Norms;
};

const num = (x: number) => String(x).replace('.', ',');
/** «4,1 – 6», «< 5,6», «> 1»; пустая норма — по фазе цикла. */
export function rangeLabel(r: Range | null | undefined): string {
  if (!r) return 'по фазе цикла';
  if (r.lo !== undefined && r.hi !== undefined) return `${num(r.lo)} – ${num(r.hi)}`;
  if (r.hi !== undefined) return `< ${num(r.hi)}`;
  if (r.lo !== undefined) return `> ${num(r.lo)}`;
  return '—';
}

export function normsLabel(n: Norms): string {
  if (n.norm) return rangeLabel(n.norm);
  return `ж ${rangeLabel(n.female)} · м ${rangeLabel(n.male)}`;
}

export type Broadcast = { id: string; text: string; recipients: number; createdAt: string };

/** Выгрузка потока в Excel: сервер даёт ссылку на 10 минут, файл открывается в браузере телефона. */
export async function exportStream(streamId: string) {
  const { url } = await api<{ url: string }>('POST', `/v1/mod/streams/${streamId}/export-link`);
  // в браузере — переход по ссылке: файл скачивается, страница остаётся (всплывающее окно Safari бы заблокировал)
  if (Platform.OS === 'web') window.location.assign(API_URL + url);
  else await Linking.openURL(API_URL + url);
}

/** Загружает данные при каждом показе экрана; reload — для ручного обновления после действий. */
export function useQuery<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>('GET', path));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Не удалось загрузить');
    } finally {
      setLoading(false);
    }
  }, [path]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { data, error, loading, reload };
}

export const LABELS: Record<MemberLabel, string> = {
  on_plan: 'По плану',
  behind: 'Отстаёт',
  no_reports: 'Без отправок',
  new: 'Новый',
};

/** «5 мин назад», «3 ч назад», «2 дн. назад» */
export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'только что';
  if (s < 3600) return `${Math.floor(s / 60)} мин назад`;
  if (s < 86400) return `${Math.floor(s / 3600)} ч назад`;
  return `${Math.floor(s / 86400)} дн. назад`;
}

/* ---------- Помощник: кому написать сегодня ---------- */

export type AttentionReason = { kind: string; level: 'high' | 'normal' | 'praise'; text: string };
export type AttentionItem = {
  membershipId: string;
  name: string;
  avatarUrl: string | null;
  phone: string | null;
  streamId: string;
  streamName: string;
  reasons: AttentionReason[];
  contactedAt: string | null;
  contactedBy: string | null;
};
export type Attention = { items: AttentionItem[]; praise: AttentionItem[]; contacted: AttentionItem[] };

/* ---------- Сводка по потокам (тренер, владелец, команда нескольких потоков) ---------- */

export type StreamSummaryRow = {
  id: string;
  name: string;
  myRole: StreamRole;
  day: number;
  durationDays: number;
  members: number;
  pending: number;
  write: number;
  praise: number;
  taskRate: number | null;
  statementsToday: number;
  measurement: { name: string; deadline: string; submitted: number } | null;
  team: number;
  lastTeamActivity: string | null;
};
