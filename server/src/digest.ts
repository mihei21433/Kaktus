/**
 * Утренняя сводка команде потока: одно уведомление в день — сколько написать, кого похвалить, сколько заявок.
 * В тексте только числа и названия потоков: без имён участников и сведений о здоровье (пуш идёт через внешние сервисы).
 */
import { attentionForStream, type AttentionItem } from './attention.js';
import type { Db } from './db/index.js';
import type { Push } from './push.js';
import { addDays } from './lib/time.js';
import { localClock } from './reminders.js';
import { STREAM_SELECT, type StreamRow } from './streams.js';

/** Время сводки — по Казахстану (единый часовой пояс с 2024 года). */
export const DIGEST_TZ = 'Asia/Almaty';
const WINDOW_MIN = 120;
const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export type StreamDigest = { name: string; write: number; praise: number; pending: number };

export function digestText(rows: StreamDigest[]): [string, string] | null {
  const live = rows.filter((r) => r.write || r.praise || r.pending);
  if (!live.length) return null;
  const part = (r: StreamDigest) =>
    [r.write ? `написать ${r.write}` : '', r.praise ? `похвалить ${r.praise}` : '', r.pending ? `заявок ${r.pending}` : ''].filter(Boolean).join(', ');
  if (live.length === 1) return ['Сводка на сегодня', `«${live[0].name}»: ${part(live[0])}`];
  const sum = live.reduce((a, r) => ({ name: '', write: a.write + r.write, praise: a.praise + r.praise, pending: a.pending + r.pending }), { name: '', write: 0, praise: 0, pending: 0 });
  return ['Сводка на сегодня', `${part(sum)} — в потоках: ${live.length}`];
}

export async function runDigest(db: Db, push: Push, now = new Date()): Promise<number> {
  const { date, minutes } = localClock(DIGEST_TZ, now);
  const users = await db.query<{ id: string; digest_time: string; platform_role: string | null }>(
    `select u.id, u.digest_time, u.platform_role from users u
     where u.is_moderator and u.digest_enabled
       and not exists (select 1 from digest_log l where l.user_id = u.id and l.date = $1)`,
    [date],
  );
  const due = users.filter((u) => /^\d{2}:\d{2}$/.test(u.digest_time) && minutes - toMinutes(u.digest_time) >= 0 && minutes - toMinutes(u.digest_time) < WINDOW_MIN);
  if (!due.length) return 0;

  // Идущие потоки; внимание по каждому считаем один раз на весь проход
  const streams = (await db.query<StreamRow>(`${STREAM_SELECT} where s.archived_at is null and not s.is_test order by s.created_at`)).filter(
    (s) => date >= s.start_date && date <= addDays(s.start_date, s.duration_days - 1),
  );
  const cache = new Map<string, AttentionItem[]>();
  const attention = async (s: StreamRow) => {
    if (!cache.has(s.id)) cache.set(s.id, await attentionForStream(db, s));
    return cache.get(s.id)!;
  };
  const pending = new Map(
    (await db.query<{ stream_id: string; n: number }>(`select stream_id, count(*)::int as n from memberships where status = 'pending' group by stream_id`)).map((r) => [r.stream_id, r.n]),
  );

  let sent = 0;
  for (const u of due) {
    let list = streams;
    if (!u.platform_role) {
      const ids = new Set((await db.query<{ stream_id: string }>('select stream_id from stream_moderators where user_id = $1', [u.id])).map((r) => r.stream_id));
      list = streams.filter((s) => ids.has(s.id));
    }
    const rows: StreamDigest[] = [];
    for (const s of list) {
      const items = (await attention(s)).filter((i) => !i.contactedAt);
      rows.push({
        name: s.name,
        write: items.filter((i) => i.reasons[0].level !== 'praise').length,
        praise: items.filter((i) => i.reasons[0].level === 'praise').length,
        pending: pending.get(s.id) ?? 0,
      });
    }
    const text = digestText(rows);
    const [ins] = await db.query('insert into digest_log (user_id, date) values ($1, $2) on conflict do nothing returning 1 as ok', [u.id, date]);
    if (!ins || !text) continue; // в пустой день ничего не шлём, но и не проверяем снова
    await push.notifyUser(u.id, text[0], text[1], { type: 'digest' });
    sent++;
  }
  return sent;
}
