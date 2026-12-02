/**
 * Новый личный код входа владельцу — если код потерян, а войти больше некому.
 * Запуск на сервере:  docker compose exec api node dist/cli/owner-code.js
 * Старый код перестаёт работать, уже открытые входы на телефонах остаются.
 */
import { AuthService } from '../auth.js';
import { loadConfig } from '../config.js';
import { openDb } from '../db/index.js';
import type { Messenger } from '../providers/index.js';

const cfg = loadConfig();
if (!cfg.databaseUrl) {
  console.error('Команда работает только на сервере с PostgreSQL (DATABASE_URL).');
  process.exit(1);
}
const db = await openDb({ url: cfg.databaseUrl, dataDir: cfg.dataDir });
try {
  const owners = await db.query<{ id: string; name: string | null }>(
    "select id, name from users where platform_role = 'owner' order by created_at",
  );
  if (!owners.length) {
    console.error('Владелец не найден.');
    process.exitCode = 1;
  } else {
    const auth = new AuthService(db, cfg, null as unknown as Messenger);
    for (const o of owners) {
      const code = await db.tx((q) => auth.setLoginCode(q, o.id));
      console.log(`Владелец ${o.name || o.id}: новый код входа  ${code}`);
    }
    console.log('Введите его в «Кактусе»: «Уже есть аккаунт — войти по коду». Запишите код в надёжное место.');
  }
} finally {
  await db.close();
}
