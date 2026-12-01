/** Уведомления команде модераторов потока. Без медицинских данных — только имя и поток. */
import type { Queryable } from './db/index.js';
import type { Push } from './push.js';

export async function notifyStreamModerators(q: Queryable, push: Push, streamId: string, title: string, body: string, data: Record<string, unknown>) {
  const mods = await q.query<{ user_id: string }>('select user_id from stream_moderators where stream_id = $1 union select owner_id from streams where id = $1', [streamId]);
  for (const m of mods) await push.notifyUser(m.user_id, title, body, data);
}

/** Новая заявка (или новый участник, если подтверждение выключено). */
export async function notifyJoin(q: Queryable, push: Push, userId: string, joined: { status: string; stream: { id: string; name: string } }) {
  const [u] = await q.query<{ name: string }>('select name from users where id = $1', [userId]);
  const who = u?.name || 'Новый участник';
  if (joined.status === 'pending') {
    await notifyStreamModerators(q, push, joined.stream.id, 'Новая заявка', `${who} хочет вступить в «${joined.stream.name}»`, { type: 'request' });
  } else {
    await notifyStreamModerators(q, push, joined.stream.id, 'Новый участник', `${who} вступил(а) в «${joined.stream.name}»`, { type: 'member' });
  }
}
