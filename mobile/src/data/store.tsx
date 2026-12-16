/**
 * Состояние приложения.
 * С сервером: каждое действие сразу меняет экран (оптимистично) и встаёт в очередь отправки (outbox.ts):
 * без интернета отметки копятся на телефоне и уходят, когда появится связь.
 * Демо-режим: всё только на телефоне.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';

import { addDays, todayKey } from '@/lib/date';
import { PHONE_STEPS_SOURCE, phoneStepsWanted, readPhoneSteps, syncDates } from '@/lib/health-steps';
import { enableStepsBackground } from '@/lib/steps-background';
import * as accounts from './accounts';
import * as api from './api';
import * as outbox from './outbox';
import { configureForegroundNotifications, registerForPush } from './push';
import { buildDemoState } from './demo';
import { CONSENT_VERSION } from './mock-server';
import { AppState, Criterion, Goal, Horizon, InterimGoal, MembershipStatus, Stream, Task } from './types';

const STORAGE_KEY = 'kaktus:v1';

export const initialState = (): AppState => ({
  consent: null,
  membership: { status: 'none', checks: 0 },
  profile: { name: '', about: '', contract: '', completed: false },
  goals: [],
  interim: [],
  tasks: [],
  statements: {},
  steps: {},
  fitness: {},
  reminders: { morning: '09:00', evening: '21:00' },
});

type Setter = (fn: (s: AppState) => AppState) => void;

type Env = {
  setState: Setter;
  get: () => AppState;
  setError: (m: string | null) => void;
  setLoggedIn: (v: boolean) => void;
};

function useActions({ setState, get, setError, setLoggedIn }: Env) {
  return useMemo(() => {
    const online = () => !get().demo && api.hasSession();

    /** Отправить очередь; если сервер что-то отклонил — сообщить. true — очередь пуста. */
    async function flushOutbox(): Promise<{ empty: boolean; rejected: boolean }> {
      const r = await outbox.flush();
      if (r.rejected.length) setError(r.rejected[r.rejected.length - 1]);
      return { empty: r.left === 0, rejected: r.rejected.length > 0 };
    }

    async function refresh() {
      if (!api.hasSession()) return;
      // Сначала отправляем накопленное: иначе свежие данные сервера затёрли бы отметки, сделанные без связи
      if (!(await flushOutbox()).empty) return;
      try {
        const server = await api.api<AppState>('GET', '/v1/me/state');
        if (outbox.outboxStatus().pending) return; // пока грузили — появились новые отметки
        setState((s) => ({ ...server, consent: server.consent ?? s.consent, demo: false }));
      } catch (e) {
        // нет связи — работаем с тем, что на телефоне; об этом говорит плашка «Нет связи»
        if (e instanceof api.ApiError && e.status !== 401 && e.status !== 0) setError(e.message);
      }
    }

    /**
     * Поставить изменение в очередь и сразу попробовать отправить.
     * key: одинаковые ключи заменяют друг друга (важно последнее значение); по умолчанию — «метод + адрес»,
     * для создания записей (POST) — каждое действие отдельно.
     */
    function sync(method: outbox.Op['method'], path: string, body?: unknown, key?: string, voice?: outbox.Op['voice']) {
      if (!online()) return;
      const k = key ?? (method === 'POST' ? `${method} ${path} ${api.uuid()}` : `${method} ${path}`);
      void outbox.enqueue({ key: k, method, path, body, voice }).then(async () => {
        // сервер что-то отклонил — вернуть экран к данным сервера
        if ((await flushOutbox()).rejected) void refresh();
      });
    }

    /** Запомнить текущий вход, чтобы вернуться к нему без кода. */
    async function rememberCurrent(): Promise<boolean> {
      const s = get();
      const sess = api.currentSession();
      if (!sess || !s.account?.id) return false;
      const role = s.account.platformRole
        ? s.account.platformRole === 'owner'
          ? 'Владелец'
          : 'Тренер'
        : s.account.isModerator
          ? 'Команда потока'
          : s.membership.stream
            ? `Участник · ${s.membership.stream.name}`
            : 'Участник';
      await accounts.rememberAccount({
        id: s.account.id,
        name: s.profile.name || s.account.phone || 'Без имени',
        role,
        avatarUrl: s.profile.avatarUrl ?? null,
        refreshToken: sess.refreshToken,
        savedAt: new Date().toISOString(),
      });
      return true;
    }

    /** Перед сменой аккаунта всё несохранённое должно уйти на сервер. */
    async function readyToSwitch(): Promise<string | null> {
      const r = await outbox.flush();
      return r.left ? 'Есть отметки, которые ещё не отправлены — дождитесь связи и попробуйте снова' : null;
    }

    return {
      refresh,

      /* --- Вход --- */
      /** Вступление без SMS: аккаунт, заявка в поток и личный код входа. */
      async joinWithStreamCode(code: string, who: { firstName: string; lastName: string; phone: string }) {
        const r = await api.joinWithStreamCode(code, who, get().consent?.version ?? CONSENT_VERSION);
        setLoggedIn(true);
        await refresh();
        return r.loginCode;
      },
      async loginWithCode(code: string) {
        await api.loginWithCode(code);
        setLoggedIn(true);
        await refresh();
        return get();
      },
      /* --- Несколько аккаунтов на телефоне --- */
      rememberCurrent,
      readyToSwitch,
      /** Переключиться на сохранённый аккаунт. */
      async switchAccount(id: string): Promise<string | null> {
        const busy = await readyToSwitch();
        if (busy) return busy;
        const target = (await accounts.loadAccounts()).find((a) => a.id === id);
        if (!target) return 'Аккаунт не найден';
        // сначала получаем вход в выбранный аккаунт; без связи ничего не меняем — текущий вход и список остаются
        let next: Awaited<ReturnType<typeof api.exchangeRefresh>>;
        try {
          next = await api.exchangeRefresh(target.refreshToken);
        } catch (e) {
          if (e instanceof api.ApiError && e.status === 401) {
            await accounts.forgetAccount(id);
            return 'Вход в этот аккаунт устарел — войдите по личному коду';
          }
          return 'Нет связи с сервером — попробуйте через минуту';
        }
        await rememberCurrent();
        await accounts.forgetAccount(id);
        api.setSession(next);
        setState((s) => ({ ...initialState(), consent: s.consent }));
        setLoggedIn(true);
        await refresh();
        if (!get().account) return 'Вход в этот аккаунт устарел — войдите по личному коду';
        void registerForPush();
        return null;
      },
      /** Добавить ещё один аккаунт: текущий запоминается, открывается вход или вступление. */
      async addAccount(): Promise<string | null> {
        const busy = await readyToSwitch();
        if (busy) return busy;
        if (!(await rememberCurrent())) return 'Не удалось запомнить текущий аккаунт';
        api.setSession(null); // без выхода на сервере — к этому аккаунту можно вернуться
        setLoggedIn(false);
        setState((s) => ({ ...initialState(), consent: s.consent }));
        return null;
      },
      /** Убрать сохранённый аккаунт с телефона (вход в нём завершается). */
      async forgetSavedAccount(id: string) {
        const a = await accounts.forgetAccount(id);
        if (a) await api.revokeRefreshToken(a.refreshToken);
      },

      /**
       * Выйти, но оставить аккаунт на телефоне: вернуться можно со стартового экрана без кода.
       * Вход на сервере не завершается (как при «Добавить аккаунт»).
       */
      async logoutKeep(): Promise<string | null> {
        const busy = await readyToSwitch();
        if (busy) return busy;
        if (!(await rememberCurrent())) return 'Не удалось запомнить аккаунт на телефоне';
        api.setSession(null);
        setLoggedIn(false);
        setState((s) => ({ ...initialState(), consent: s.consent }));
        return null;
      },

      async logout() {
        await outbox.clearOutbox();
        await api.logout();
        setLoggedIn(false);
        setState(() => initialState());
      },

      /* --- Согласие --- */
      acceptConsent() {
        setState((s) => ({
          ...s,
          consent: { version: CONSENT_VERSION, acceptedAt: new Date().toISOString(), aiTransfer: false },
        }));
        sync('POST', '/v1/me/consent', { version: CONSENT_VERSION });
      },
      setAiTransfer(v: boolean) {
        setState((s) => (s.consent ? { ...s, consent: { ...s.consent, aiTransfer: v } } : s));
        sync('PUT', '/v1/me/consent', { aiTransfer: v });
      },

      /* --- Поток --- */
      async joinByCode(code: string): Promise<{ ok: true } | { ok: false; error: string }> {
        try {
          const r = await api.api<{ status: MembershipStatus; stream: Stream }>('POST', '/v1/me/join', { code });
          setState((s) => ({
            ...s,
            membership: { status: r.status, stream: r.stream, requestedAt: new Date().toISOString(), checks: 0 },
          }));
          if (r.status === 'approved') await refresh();
          return { ok: true };
        } catch (e) {
          return { ok: false, error: e instanceof api.ApiError ? e.message : 'Не удалось отправить заявку' };
        }
      },
      async checkStatus(): Promise<MembershipStatus> {
        try {
          const r = await api.api<{ status: MembershipStatus; stream?: Stream }>('GET', '/v1/me/membership');
          if (r.status === 'approved') await refresh();
          else setState((s) => ({ ...s, membership: { ...s.membership, status: r.status, stream: r.stream ?? s.membership.stream } }));
          return r.status;
        } catch (e) {
          setError(e instanceof api.ApiError ? e.message : 'Не удалось проверить статус');
          return get().membership.status;
        }
      },
      async cancelRequest() {
        if (online()) {
          try {
            await api.api('POST', '/v1/me/join/cancel');
          } catch (e) {
            setError(e instanceof api.ApiError ? e.message : 'Не удалось отозвать заявку');
            return;
          }
        }
        setState((s) => ({ ...s, membership: { status: 'none', checks: 0 } }));
      },
      async leaveStream() {
        if (online()) {
          try {
            await outbox.flush(); // сначала отправить отметки, сделанные без связи
            await api.api('POST', '/v1/me/leave');
          } catch (e) {
            setError(e instanceof api.ApiError ? e.message : 'Не удалось выйти из потока');
            return;
          }
        }
        setState((s) => (s.demo ? { ...initialState(), consent: s.consent } : { ...s, ...emptyData(), membership: { status: 'none', checks: 0 } }));
      },
      async deleteAccount(): Promise<boolean> {
        if (online()) {
          try {
            await api.api('DELETE', '/v1/me');
          } catch (e) {
            setError(e instanceof api.ApiError ? e.message : 'Не удалось удалить аккаунт');
            return false;
          }
          await outbox.clearOutbox();
          await api.logout();
          setLoggedIn(false);
        }
        setState(() => initialState());
        return true;
      },
      loadDemo() {
        setState(() => buildDemoState());
      },

      /* --- Профиль --- */
      saveProfile(p: { name?: string; phone?: string; about: string; contract: string; accepted: boolean }) {
        setState((s) => ({
          ...s,
          profile: {
            ...s.profile,
            name: p.name ?? s.profile.name,
            phone: p.phone ?? s.profile.phone,
            about: p.about,
            contract: s.profile.contractAcceptedAt ? s.profile.contract : p.contract,
            contractAcceptedAt: p.accepted ? s.profile.contractAcceptedAt ?? new Date().toISOString() : s.profile.contractAcceptedAt,
            completed: true,
          },
        }));
        sync('PUT', '/v1/me/profile', p);
      },
      skipProfile() {
        setState((s) => ({ ...s, profile: { ...s.profile, completed: true } }));
        sync('POST', '/v1/me/profile/skip');
      },

      /* --- Задачи --- */
      toggleTask(id: string, date: string) {
        const done = !get().tasks.find((t) => t.id === id)?.completions[date];
        setState((s) => ({
          ...s,
          tasks: s.tasks.map((t) => (t.id === id ? { ...t, completions: { ...t.completions, [date]: done } } : t)),
        }));
        sync('PUT', `/v1/me/tasks/${id}/completions/${date}`, { done });
      },
      addTask(t: Omit<Task, 'id' | 'completions'>) {
        const task: Task = { ...t, id: api.uuid(), completions: {} };
        setState((s) => ({ ...s, tasks: [...s.tasks, task] }));
        sync('POST', '/v1/me/tasks', {
          id: task.id,
          goalId: task.goalId,
          text: task.text,
          date: task.date,
          repeatDaily: task.repeatDaily,
          minValue: task.minValue,
          unit: task.unit,
        });
      },
      /** Сегодняшний или будущий шаг удаляется целиком; «каждый день», начатый раньше, — обрывается вчерашним днём. */
      deleteTask(id: string) {
        const today = todayKey();
        const yesterday = addDays(today, -1);
        setState((s) => ({
          ...s,
          tasks: s.tasks.flatMap((t) => {
            if (t.id !== id || t.fromModerator) return [t];
            if (t.date >= today) return [];
            return t.repeatDaily ? [{ ...t, endDate: t.endDate && t.endDate < yesterday ? t.endDate : yesterday }] : [t];
          }),
        }));
        sync('DELETE', `/v1/me/tasks/${id}`);
      },

      /* --- Заявление --- */
      sendStatement(text: string) {
        const date = todayKey();
        setState((s) => ({
          ...s,
          statements: { ...s.statements, [date]: { text, sentAt: new Date().toISOString(), kind: 'text' } },
        }));
        sync('PUT', `/v1/me/statements/${date}`, { text }, `statement ${date}`);
      },
      /** Голосовое заявление: файл с телефона уходит на сервер (в демо — остаётся на телефоне). */
      async sendVoice(uri: string, durationSec: number, mimeType: string): Promise<boolean> {
        const date = todayKey();
        const sentAt = new Date().toISOString();
        // Запись остаётся на телефоне (localUri), пока не уйдёт на сервер; без связи — ждёт в очереди
        setState((s) => ({ ...s, statements: { ...s.statements, [date]: { text: '', kind: 'voice', sentAt, durationSec, localUri: uri } } }));
        sync('PUT', `/v1/me/statements/${date}/voice?duration=${durationSec}`, undefined, `statement ${date}`, { uri, mime: mimeType });
        return true;
      },

      /* --- Шаги и нормативы --- */
      /** Шаги из телефона (Health Connect): за сегодня и 6 прошлых дней, только изменившиеся. */
      async syncPhoneSteps(): Promise<boolean> {
        if (get().demo || !online() || !(await phoneStepsWanted())) return false;
        void enableStepsBackground();
        const s0 = get();
        if (s0.membership.status !== 'approved' || !s0.membership.stream?.modules.steps) return false;
        let days: Awaited<ReturnType<typeof readPhoneSteps>>;
        try {
          const since = [s0.membership.stream.startDate, s0.membership.requestedAt?.slice(0, 10) ?? ''].sort()[1];
          days = await readPhoneSteps(syncDates(todayKey(), since));
        } catch {
          return false; // разрешение отозвали или Health Connect недоступен — экран «Шаги» подскажет
        }
        for (const [date, d] of Object.entries(days)) {
          if (!d.count || get().steps[date] === d.count) continue;
          setState((s) => ({ ...s, steps: { ...s.steps, [date]: d.count }, stepsSource: { ...s.stepsSource, [date]: 'телефон' } }));
          sync('PUT', `/v1/me/steps/${date}`, { count: d.count, source: PHONE_STEPS_SOURCE, origin: d.origin ?? undefined }, `PUT /v1/me/steps/${date}`);
        }
        return true;
      },
      setSteps(count: number) {
        const date = todayKey();
        setState((s) => ({ ...s, steps: { ...s.steps, [date]: count } }));
        sync('PUT', `/v1/me/steps/${date}`, { count });
      },
      setFitness(normId: string, value: number) {
        const d = todayKey();
        setState((s) => ({ ...s, fitness: { ...s.fitness, [d]: { ...s.fitness[d], [normId]: value } } }));
        sync('PUT', `/v1/me/fitness/${d}/${normId}`, { value });
      },

      /* --- Цели --- */
      saveGoal(id: string, patch: Partial<Pick<Goal, 'result' | 'criteria' | 'splitWeekly' | 'title'>>) {
        setState((s) => ({ ...s, goals: s.goals.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));
        // правки цели — частичные, поэтому не заменяют друг друга
        sync('PUT', `/v1/me/goals/${id}`, patch, `goal ${id} ${api.uuid()}`);
      },
      createGoal(title: string, result: string) {
        const id = api.uuid();
        setState((s) => ({
          ...s,
          goals: [...s.goals, { id, title, result, color: '#9AA6B2', hint: '', criteria: [], custom: true, splitWeekly: false }],
        }));
        sync('POST', '/v1/me/goals', { id, title, result });
        return id;
      },
      addInterim(g: { goalId: string; horizon: Horizon; text: string; target?: number; unit?: string }) {
        const id = api.uuid();
        setState((s) => ({ ...s, interim: [...s.interim, { ...g, id, progress: 0, startDate: todayKey() }] }));
        sync('POST', '/v1/me/interim', { id, ...g });
      },
      setInterimProgress(id: string, progress: number) {
        const value = Math.max(0, progress);
        setState((s) => ({ ...s, interim: s.interim.map((i) => (i.id === id ? { ...i, progress: value } : i)) }));
        sync('PUT', `/v1/me/interim/${id}`, { progress: value });
      },
    };
  }, [setState, get, setError, setLoggedIn]);
}

function emptyData(): Pick<AppState, 'goals' | 'interim' | 'tasks' | 'statements' | 'steps' | 'fitness'> {
  return { goals: [], interim: [], tasks: [], statements: {}, steps: {}, fitness: {} };
}

export type Actions = ReturnType<typeof useActions>;

type Ctx = {
  state: AppState;
  actions: Actions;
  hydrated: boolean;
  loggedIn: boolean;
  error: string | null;
  clearError: () => void;
  showError: (message: string) => void;
};
const AppContext = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setRaw] = useState<AppState>(initialState);
  const [hydrated, setHydrated] = useState(false);
  const [loggedIn, setLoggedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef(state);
  useEffect(() => {
    ref.current = state;
  }, [state]);

  const setState = useCallback<Setter>(
    (fn) =>
      setRaw((s) => {
        const next = fn(s);
        ref.current = next;
        return next;
      }),
    [],
  );
  const get = useCallback(() => ref.current, []);
  const actions = useActions({ setState, get, setError, setLoggedIn });

  // Загрузка: кэш с телефона, затем свежие данные с сервера
  useEffect(() => {
    api.onSessionExpired(() => {
      setLoggedIn(false);
      setState((s) => ({ ...initialState(), consent: s.consent }));
      setError('Сессия устарела. Войдите заново');
    });
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) setState(() => ({ ...initialState(), ...JSON.parse(raw) }));
      } catch {}
      const session = await api.initSession();
      setLoggedIn(!!session);
      setHydrated(true);
      if (session && !ref.current.demo) {
        await actions.refresh();
        void actions.syncPhoneSteps();
      }
    })();
  }, [actions, setState]);

  useEffect(() => {
    if (hydrated) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
  }, [state, hydrated]);

  // Пуш-уведомления: показ при открытом приложении и регистрация после входа
  // (нажатие на уведомление обрабатывает NotificationRouter)
  useEffect(() => {
    configureForegroundNotifications();
  }, []);
  useEffect(() => {
    if (loggedIn && hydrated) void registerForPush();
  }, [loggedIn, hydrated]);

  // Возврат в приложение — подтягиваем изменения (одобрение заявки, задачи от модератора)
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (st) => {
      if (st === 'active' && api.hasSession() && !ref.current.demo) void actions.syncPhoneSteps().finally(() => actions.refresh());
    });
    return () => sub.remove();
  }, [actions]);

  // Без связи: пока в очереди что-то есть, пробуем отправить раз в 20 секунд
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const unsub = outbox.subscribe((st) => {
      if (st.pending && !timer) {
        timer = setInterval(() => {
          if (RNAppState.currentState === 'active' && api.hasSession()) void actions.refresh();
        }, 20_000);
      } else if (!st.pending && timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    return () => {
      unsub();
      if (timer) clearInterval(timer);
    };
  }, [actions]);

  const clearError = useCallback(() => setError(null), []);
  const showError = useCallback((m: string) => setError(m), []);
  const value = useMemo(
    () => ({ state, actions, hydrated, loggedIn, error, clearError, showError }),
    [state, actions, hydrated, loggedIn, error, clearError, showError],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp вне AppProvider');
  return ctx;
}

/* ---------- Селекторы ---------- */

export function tasksForDate(tasks: Task[], date: string): Task[] {
  return tasks.filter((t) => (t.repeatDaily ? t.date <= date && (!t.endDate || date <= t.endDate) : t.date === date));
}

export function goalProgress(g: Goal): number {
  if (!g.criteria.length) return 0;
  return g.criteria.filter((c: Criterion) => c.done).length / g.criteria.length;
}

export function interimLabel(i: InterimGoal): string {
  return i.target ? `${i.progress}/${i.target}` : `${i.progress}`;
}
