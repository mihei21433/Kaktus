/**
 * Роли и доступ.
 * Платформа: владелец (всё, назначает тренеров), тренер (видит все потоки, создаёт потоки).
 * Поток: координатор и модератор — только в своём потоке.
 * Работа с потоком (участники, данные, настройки) у всех ролей полная; различие — сколько потоков видно и кого можно назначать.
 */
import type { Queryable } from './db/index.js';
import { forbidden, notFound } from './lib/errors.js';

export type PlatformRole = 'owner' | 'trainer';
export type StreamRole = PlatformRole | 'coordinator' | 'moderator';
export type TeamRole = 'coordinator' | 'moderator';

export const RANK: Record<StreamRole, number> = { owner: 4, trainer: 3, coordinator: 2, moderator: 1 };

export async function requireModerator(q: Queryable, userId: string) {
  const [u] = await q.query<{ is_moderator: boolean }>('select is_moderator from users where id = $1', [userId]);
  if (!u?.is_moderator) throw forbidden('Раздел доступен только модераторам');
}

export async function platformRole(q: Queryable, userId: string): Promise<PlatformRole | null> {
  const [u] = await q.query<{ platform_role: PlatformRole | null }>('select platform_role from users where id = $1', [userId]);
  return u?.platform_role ?? null;
}

/** Роль пользователя в потоке; чужой поток — «не найден», чтобы не выдавать его существование. */
export async function streamRole(q: Queryable, userId: string, streamId: string): Promise<StreamRole> {
  const [r] = await q.query<{ platform_role: PlatformRole | null; team_role: TeamRole | null; exists: boolean }>(
    `select u.platform_role, sm.role as team_role, exists (select 1 from streams where id = $2) as exists
     from users u left join stream_moderators sm on sm.user_id = u.id and sm.stream_id = $2 where u.id = $1`,
    [userId, streamId],
  );
  if (!r?.exists) throw notFound('Поток не найден');
  if (r.platform_role) return r.platform_role;
  if (r.team_role) return r.team_role;
  throw notFound('Поток не найден');
}

export async function requireStreamAccess(q: Queryable, userId: string, streamId: string) {
  return streamRole(q, userId, streamId);
}

/** Настройки потока — у всех ролей команды (так решил владелец). Оставлено отдельной функцией, чтобы правило было в одном месте. */
export async function requireOwner(q: Queryable, userId: string, streamId: string) {
  return streamRole(q, userId, streamId);
}

/** Программа потока (сроки и цели, модули, нормативы, нормы анализов, шаблон) — вся команда потока, модератор тоже (так решил владелец). */
export async function requireProgramEditor(q: Queryable, userId: string, streamId: string): Promise<StreamRole> {
  return streamRole(q, userId, streamId);
}

/** Удалять из программы потока (например, свой срок целей) — тренер, координатор и владелец. Модератор всё настраивает, но не удаляет. */
export async function requireRemover(q: Queryable, userId: string, streamId: string): Promise<StreamRole> {
  const role = await streamRole(q, userId, streamId);
  if (RANK[role] < RANK.coordinator) throw forbidden('Удалять может тренер или координатор. Срок можно выключить');
  return role;
}

/** Создавать потоки — владелец и тренеры. */
export async function requirePlatformStaff(q: Queryable, userId: string) {
  if (!(await platformRole(q, userId))) throw forbidden('Создавать потоки могут владелец и тренеры');
}

/** Кого можно назначить в поток: тренер и владелец — координаторов и модераторов, координатор и модератор — модераторов. */
export function canAssign(actor: StreamRole, target: TeamRole): boolean {
  if (target === 'coordinator') return RANK[actor] >= RANK.trainer;
  return true;
}

/** Убрать из команды или выдать новый код можно только тому, кто ниже по роли. */
export function canManage(actor: StreamRole, target: StreamRole): boolean {
  return RANK[actor] > RANK[target];
}

/** Условие SQL «поток виден пользователю $N»: свой поток или платформенная роль. Архивные — отдельно.
 * Потоки проверки нагрузки (is_test) видит только их тестовая команда — владельцу и тренерам они не показываются. */
export const visibleStream = (param: string, archived = false) =>
  `(s.archived_at is ${archived ? 'not ' : ''}null and (exists (select 1 from users pu where pu.id = ${param} and pu.platform_role is not null)
    or exists (select 1 from stream_moderators vm where vm.stream_id = s.id and vm.user_id = ${param}))
    and (not s.is_test or not exists (select 1 from users tu where tu.id = ${param} and tu.platform_role is not null)))`;

/** Архивировать поток — владелец и тренеры. */
export async function requireArchiver(q: Queryable, userId: string) {
  if (!(await platformRole(q, userId))) throw forbidden('Отправить поток в архив могут владелец и тренеры');
}

export const myRoleSql = (param: string) =>
  `coalesce((select platform_role from users where id = ${param}), (select role from stream_moderators where stream_id = s.id and user_id = ${param}))`;

export const ROLE_LABEL: Record<StreamRole, string> = { owner: 'Владелец', trainer: 'Тренер', coordinator: 'Координатор', moderator: 'Модератор' };
