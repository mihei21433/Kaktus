/**
 * TestFlight для команды: внешняя группа «Команда» с общей ссылкой, последняя сборка в ней, отправка на проверку Apple.
 * Запуск: Actions → «TestFlight для команды». Ключ App Store Connect — из секретов (ASC_API_KEY, ASC_KEY_ID, ASC_ISSUER_ID).
 * Контакты для проверяющих (имя, телефон, почта) и почта для отзывов заполняются один раз вручную в App Store Connect.
 */
import { createPrivateKey, sign } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const APP_ID = process.env.ASC_APP_ID;
const REVIEW_CODE = (process.env.REVIEW_CODE || '').trim();
const GROUP = 'Команда';
const summary = (s) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + '\n');

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'ES256', kid: process.env.ASC_KEY_ID, typ: 'JWT' });
  const body = b64({ iss: process.env.ASC_ISSUER_ID, iat: now, exp: now + 1100, aud: 'appstoreconnect-v1' });
  const key = createPrivateKey(process.env.ASC_API_KEY);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${body}.${sig}`;
}
async function asc(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify({ data: body }) : undefined,
  });
  const text = await r.text();
  const j = text ? JSON.parse(text) : {};
  if (!r.ok) {
    const e = new Error(`${method} ${path} → ${r.status}: ${(j.errors || []).map((x) => x.detail || x.title).join('; ')}`);
    e.status = r.status;
    e.body = j;
    throw e;
  }
  return j;
}

// 1. Последняя обработанная сборка
const builds = await asc('GET', `/v1/builds?filter[app]=${APP_ID}&sort=-uploadedDate&limit=5&fields[builds]=version,processingState,expired,uploadedDate`);
for (const b of builds.data) console.log(`  сборка ${b.attributes.version}: ${b.attributes.processingState}${b.attributes.expired ? ', истекла' : ''}, загружена ${b.attributes.uploadedDate}`);
const build = builds.data.find((b) => b.attributes.processingState === 'VALID' && !b.attributes.expired);
if (!build) {
  const app = await asc('GET', `/v1/apps/${APP_ID}?fields[apps]=name,bundleId`).catch((e) => ({ error: e.message }));
  console.log('Приложение:', JSON.stringify(app.data?.attributes ?? app.error));
  const all = await asc('GET', `/v1/apps/${APP_ID}/builds?limit=10`).catch((e) => ({ data: [], error: e.message }));
  console.log('Сборки приложения:', all.error ?? (all.data.map((b) => `${b.attributes.version} ${b.attributes.processingState}`).join(', ') || 'нет'));
  const pre = await asc('GET', `/v1/apps/${APP_ID}/preReleaseVersions?limit=5`).catch((e) => ({ data: [], error: e.message }));
  console.log('Версии:', pre.error ?? (pre.data.map((v) => v.attributes.version).join(', ') || 'нет'));
}
if (!build) throw new Error('Нет готовой сборки в TestFlight — сначала Actions → «Сборка iPhone»');
console.log(`Сборка: ${build.attributes.version} (${build.id})`);

// 2. «Что тестировать» для сборки
const WHATS_NEW =
  'Рабочая версия «Кактуса» для команды. Проверьте: вход по коду, задачи дня, заявление, шаги из «Здоровья», рейтинг недели, «Блог». ' +
  'Обновления приходят сами — закройте и откройте приложение. Ошибки присылайте скриншотом через TestFlight.';
const bl = await asc('GET', `/v1/builds/${build.id}/betaBuildLocalizations`);
const blRu = bl.data.find((x) => x.attributes.locale === 'ru');
if (blRu) await asc('PATCH', `/v1/betaBuildLocalizations/${blRu.id}`, { type: 'betaBuildLocalizations', id: blRu.id, attributes: { whatsNew: WHATS_NEW } });
else
  await asc('POST', '/v1/betaBuildLocalizations', {
    type: 'betaBuildLocalizations',
    attributes: { locale: 'ru', whatsNew: WHATS_NEW },
    relationships: { build: { data: { type: 'builds', id: build.id } } },
  });

// 3. Описание приложения для тестировщиков и политика конфиденциальности (почту для отзывов не трогаем)
const DESCRIPTION = 'Дневник программы Vector: цели, ежедневные задачи, заявления, шаги, анализы и «Блог». Вступление — по коду потока от модератора.';
const al = await asc('GET', `/v1/apps/${APP_ID}/betaAppLocalizations`);
const alRu = al.data.find((x) => x.attributes.locale === 'ru') || al.data[0];
const alAttrs = { description: DESCRIPTION, privacyPolicyUrl: 'https://app.vectorfamily.kz/legal/privacy' };
if (alRu) await asc('PATCH', `/v1/betaAppLocalizations/${alRu.id}`, { type: 'betaAppLocalizations', id: alRu.id, attributes: alAttrs });
else
  await asc('POST', '/v1/betaAppLocalizations', {
    type: 'betaAppLocalizations',
    attributes: { locale: 'ru', ...alAttrs },
    relationships: { app: { data: { type: 'apps', id: APP_ID } } },
  });
const feedbackEmail = (alRu || {}).attributes?.feedbackEmail;

// 4. Сведения для проверяющих: как войти (код потока для проверки)
const rd = (await asc('GET', `/v1/apps/${APP_ID}/betaAppReviewDetail`)).data;
const notes =
  'The app is a diary for participants of Vector self-development streams (Kazakhstan). No password or SMS: sign-in is by code. ' +
  (REVIEW_CODE
    ? `To sign in: accept the documents, tap "Вступить по коду" (Join by code), enter the stream code ${REVIEW_CODE}, fill in the name and tap continue. `
    : '') +
  'Steps are read from Apple Health only with the user\'s permission (read-only, step count only). ' +
  'Account deletion: Profile → «Удалить аккаунт». Interface language: Russian.';
const a = rd.attributes;
// Apple не даёт сохранить заметку, пока не заполнены контакты — тогда пропускаем, допишем при следующем запуске
if (a.contactFirstName && a.contactLastName && a.contactPhone && a.contactEmail)
  await asc('PATCH', `/v1/betaAppReviewDetails/${rd.id}`, {
    type: 'betaAppReviewDetails',
    id: rd.id,
    attributes: { notes, demoAccountRequired: false },
  });
const missing = [
  !a.contactFirstName && 'имя',
  !a.contactLastName && 'фамилия',
  !a.contactPhone && 'телефон',
  !a.contactEmail && 'почта',
  !feedbackEmail && 'почта для отзывов (Feedback Email)',
].filter(Boolean);
// без кода потока проверяющие не войдут — не отправляем, чтобы Apple не отклонил
if (!REVIEW_CODE) missing.push('код потока «Проверка Apple» (поле review_code при запуске)');

// 5. Внешняя группа с общей ссылкой
// Внутренняя группа с тем же именем (добавляли коллег вручную) не подходит: общей ссылки у неё быть не может
const groups = (await asc('GET', `/v1/betaGroups?filter[app]=${APP_ID}&limit=50`)).data;
for (const g of groups) console.log(`  группа «${g.attributes.name}»: ${g.attributes.isInternalGroup ? 'внутренняя' : 'внешняя'}${g.attributes.publicLink ? ', ссылка ' + g.attributes.publicLink : ''}`);
let group = groups.find((g) => g.attributes.name === GROUP && !g.attributes.isInternalGroup);
if (!group)
  group = (
    await asc('POST', '/v1/betaGroups', {
      type: 'betaGroups',
      attributes: { name: GROUP, publicLinkEnabled: true, publicLinkLimitEnabled: false, feedbackEnabled: true },
      relationships: { app: { data: { type: 'apps', id: APP_ID } } },
    })
  ).data;
else if (!group.attributes.publicLinkEnabled)
  group = (await asc('PATCH', `/v1/betaGroups/${group.id}`, { type: 'betaGroups', id: group.id, attributes: { publicLinkEnabled: true, publicLinkLimitEnabled: false } })).data;
await asc('POST', `/v1/betaGroups/${group.id}/relationships/builds`, [{ type: 'builds', id: build.id }]);
console.log(`Группа «${GROUP}»: сборка добавлена`);

// 6. Проверка Apple для внешнего тестирования
if (missing.length) {
  summary(`### Почти готово\n\nГруппа «${GROUP}» создана, сборка в ней. Чтобы отправить на проверку Apple, не хватает: **${missing.join(', ')}** (контакты — App Store Connect → TestFlight → «Информация о тесте»). Затем запустите этот workflow ещё раз.`);
  console.log(`::warning::Не заполнено в App Store Connect: ${missing.join(', ')}`);
} else {
  const state = (await asc('GET', `/v1/builds/${build.id}/betaAppReviewSubmission`).catch(() => ({ data: null }))).data;
  if (!state) {
    await asc('POST', '/v1/betaAppReviewSubmissions', { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: build.id } } } });
    console.log('Отправлено на проверку Apple');
  } else console.log(`Проверка Apple: ${state.attributes.betaReviewState}`);
  const g = (await asc('GET', `/v1/betaGroups/${group.id}`)).data;
  summary(
    `### TestFlight для команды\n\n- Сборка: ${build.attributes.version}\n- Проверка Apple: ${state ? state.attributes.betaReviewState : 'WAITING_FOR_REVIEW (отправлено)'}\n` +
      `- Общая ссылка: ${g.attributes.publicLink || 'появится после одобрения'}\n`,
  );
  console.log('Ссылка:', g.attributes.publicLink || 'появится после одобрения Apple');
}
