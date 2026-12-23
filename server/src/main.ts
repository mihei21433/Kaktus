import { mkdir } from 'node:fs/promises';

import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { migrate, openDb } from './db/index.js';
import { assertNotLocked, holdLock } from './db/lock.js';
import { createPush } from './push.js';
import { runDigest } from './digest.js';
import { InstagramClient } from './instagram/client.js';
import { runInstagramSync } from './instagram/sync.js';
import { runCalendarReminders, runReminders } from './reminders.js';
import { ocrAvailable } from './recognition/ocr.js';
import { FileStore } from './files.js';
import { recoverLoadTest } from './load-test.js';

const cfg = loadConfig();
if (!cfg.databaseUrl) {
  await mkdir(cfg.dataDir, { recursive: true });
  assertNotLocked(cfg.dataDir);
  holdLock(cfg.dataDir);
}
const db = await openDb({ url: cfg.databaseUrl, dataDir: cfg.dataDir });
const app = await buildApp(db, cfg);

await migrate(db, (m) => app.log.info(m));
await recoverLoadTest(db, new FileStore(cfg.uploadDir)).catch((e) => app.log.error(e, 'уборка после проверки нагрузки'));
void ocrAvailable().then((ok) => app.log.info(ok ? 'Распознавание бланков: включено (Tesseract)' : 'Распознавание бланков: Tesseract не найден — кнопка «Распознать» вернёт ошибку'));
app.log.info(
  `База: ${db.kind === 'pglite' ? `встроенная (${cfg.dataDir})` : 'PostgreSQL'}; SMS: ${cfg.sms.provider}; почта: ${cfg.email.provider}` +
    (cfg.devReturnCodes ? '; коды входа возвращаются в ответе (тестовый режим)' : ''),
);

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: cfg.port, host: cfg.host });

// Напоминания: проверка раз в минуту
const push = createPush(db, cfg, app.log);
const ig = new InstagramClient(cfg.instagram);
const tick = () =>
  runReminders(db, push)
    .then((n) => n && app.log.info(`напоминаний отправлено: ${n}`))
    .catch((e) => app.log.error(e, 'ошибка напоминаний'))
    .then(() => runCalendarReminders(db, push))
    .then((n) => n && app.log.info(`напоминаний о календаре отправлено: ${n}`))
    .catch((e) => app.log.error(e, 'ошибка напоминаний о календаре'))
    .then(() => runDigest(db, push))
    .then((n) => n && app.log.info(`утренних сводок отправлено: ${n}`))
    .catch((e) => app.log.error(e, 'ошибка утренней сводки'))
    .then(() => runInstagramSync(db, ig, cfg.jwtSecret))
    .catch((e) => app.log.error(e, 'ошибка синхронизации Instagram'));
setInterval(tick, 60_000);
void tick();
