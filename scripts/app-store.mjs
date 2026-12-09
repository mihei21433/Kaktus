/**
 * Страница «Кактуса» в App Store: тексты, скриншоты, категория, возрастной рейтинг, сведения для проверки, сборка.
 * Запуск: Actions → «TestFlight и App Store» → режим appstore. Тексты — mobile/store/app-store.json, скриншоты — mobile/store/screenshots.
 * SUBMIT=true — отправить версию на проверку Apple (только после того, как владелец заполнил «Конфиденциальность»,
 * цену и страны в App Store Connect вручную: этих настроек нет в API или они требуют ручного подтверждения).
 * Запускать можно сколько угодно раз — ничего не задваивает.
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

import { asc, summary } from './asc-lib.mjs';

const APP_ID = process.env.ASC_APP_ID;
const REVIEW_CODE = (process.env.REVIEW_CODE || '').trim();
const SUBMIT = process.env.SUBMIT === 'true';
const meta = JSON.parse(readFileSync('mobile/store/app-store.json', 'utf8'));
const VERSION = JSON.parse(readFileSync('mobile/app.json', 'utf8')).expo.version;
const todo = [];
const log = (...a) => console.log(...a);

// 1. Сборка: последняя готовая
const builds = (await asc('GET', `/v1/builds?filter[app]=${APP_ID}&sort=-uploadedDate&limit=5&fields[builds]=version,processingState,expired,uploadedDate`)).data;
for (const b of builds) log(`  сборка ${b.attributes.version}: ${b.attributes.processingState}${b.attributes.expired ? ', истекла' : ''}`);
const build = builds.find((b) => b.attributes.processingState === 'VALID' && !b.attributes.expired);
if (!build) throw new Error('Нет готовой сборки — сначала Actions → «Сборка iPhone»');
log(`Сборка для App Store: ${build.attributes.version}`);

// 2. Сведения о приложении: категория, название, подзаголовок, политика
const infos = (await asc('GET', `/v1/apps/${APP_ID}/appInfos`)).data;
const info = infos.find((i) => !['READY_FOR_DISTRIBUTION', 'READY_FOR_SALE'].includes(i.attributes.appStoreState ?? i.attributes.state)) || infos[0];
await asc('PATCH', `/v1/appInfos/${info.id}`, {
  type: 'appInfos',
  id: info.id,
  relationships: {
    primaryCategory: { data: { type: 'appCategories', id: meta.primaryCategory } },
    secondaryCategory: { data: { type: 'appCategories', id: meta.secondaryCategory } },
  },
});
log(`Категории: ${meta.primaryCategory}, ${meta.secondaryCategory}`);

const infoLocs = (await asc('GET', `/v1/appInfos/${info.id}/appInfoLocalizations`)).data;
log(`Языки страницы: ${infoLocs.map((l) => `${l.attributes.locale} «${l.attributes.name}»`).join(', ')}`);
const infoAttrs = { name: meta.name, subtitle: meta.subtitle, privacyPolicyUrl: meta.privacyPolicyUrl };
if (!infoLocs.some((l) => l.attributes.locale === meta.locale))
  infoLocs.push(
    (
      await asc('POST', '/v1/appInfoLocalizations', {
        type: 'appInfoLocalizations',
        attributes: { locale: meta.locale, ...infoAttrs },
        relationships: { appInfo: { data: { type: 'appInfos', id: info.id } } },
      })
    ).data,
  );
for (const l of infoLocs) {
  // имя на других языках не трогаем — оно могло быть задано при создании приложения
  const attrs = { subtitle: meta.subtitle, privacyPolicyUrl: meta.privacyPolicyUrl };
  await asc('PATCH', `/v1/appInfoLocalizations/${l.id}`, { type: 'appInfoLocalizations', id: l.id, attributes: attrs });
  if (l.attributes.locale === meta.locale && l.attributes.name !== meta.name)
    await asc('PATCH', `/v1/appInfoLocalizations/${l.id}`, { type: 'appInfoLocalizations', id: l.id, attributes: { name: meta.name } }).catch((e) => {
      if (e.status !== 409) throw e;
      log(`::warning::Название «${meta.name}» в App Store занято — остаётся «${l.attributes.name}»`);
      todo.push(`название «${meta.name}» занято — выбрать другое (mobile/store/app-store.json → name)`);
    });
}

// 3. Права на контент: всё своё
await asc('PATCH', `/v1/apps/${APP_ID}`, { type: 'apps', id: APP_ID, attributes: { contentRightsDeclaration: 'DOES_NOT_USE_THIRD_PARTY_CONTENT' } });

// 4. Возрастной рейтинг: медицинская информация — изредка (анализы, индекс здоровья), остального нет
try {
  const ar = (await asc('GET', `/v1/appInfos/${info.id}/ageRatingDeclaration`)).data;
  const want = {
    medicalOrTreatmentInformation: 'INFREQUENT_OR_MILD',
    healthOrWellnessTopics: true,
    alcoholTobaccoOrDrugUseOrReferences: 'NONE',
    contests: 'NONE',
    gamblingSimulated: 'NONE',
    horrorOrFearThemes: 'NONE',
    matureOrSuggestiveThemes: 'NONE',
    profanityOrCrudeHumor: 'NONE',
    sexualContentGraphicAndNudity: 'NONE',
    sexualContentOrNudity: 'NONE',
    violenceCartoonOrFantasy: 'NONE',
    violenceRealistic: 'NONE',
    violenceRealisticProlongedGraphicOrSadistic: 'NONE',
    gunsOrOtherWeapons: 'NONE',
    gambling: false,
    lootBox: false,
    unrestrictedWebAccess: false,
    advertising: false,
    parentalControls: false,
    ageAssurance: false,
    // в «Блоге» участники потока видят ссылки на публикации друг друга — это контент пользователей,
    // но только внутри закрытого потока под присмотром команды; переписки и соцсети нет
    userGeneratedContent: true,
    messagingAndChat: false,
    socialMedia: false,
    datingAndRelationships: false,
    sharedLocation: false,
    socialMediaAgeRestricted: false,
  };
  const required = ['userGeneratedContent', 'messagingAndChat', 'socialMedia'];
  const attrs = Object.fromEntries(Object.entries(want).filter(([k]) => k in ar.attributes || required.includes(k)));
  await asc('PATCH', `/v1/ageRatingDeclarations/${ar.id}`, { type: 'ageRatingDeclarations', id: ar.id, attributes: attrs });
  const after = (await asc('GET', `/v1/appInfos/${info.id}/ageRatingDeclaration`)).data.attributes;
  // необязательные: детская категория, корейский рейтинг, своя страница о возрасте
  const optional = ['kidsAgeBand', 'gracRatingClassificationNumber', 'developerAgeRatingInfoUrl', 'koreaAgeRatingOverride', 'ageRatingOverride'];
  const open = Object.entries(after).filter(([k, v]) => v === null && !optional.includes(k)).map(([k]) => k);
  log('Возрастной рейтинг заполнен' + (open.length ? `, без ответа: ${open.join(', ')}` : ''));
  if (open.length) todo.push(`возрастной рейтинг — ответить на вопросы: ${open.join(', ')}`);
} catch (e) {
  log(`::warning::Возрастной рейтинг: ${e.message}`);
  todo.push('возрастной рейтинг — заполнить вручную');
}

// 5. Версия
const versions = (await asc('GET', `/v1/apps/${APP_ID}/appStoreVersions?filter[platform]=IOS&limit=10`)).data;
for (const v of versions) log(`  версия ${v.attributes.versionString}: ${v.attributes.appStoreState ?? v.attributes.appVersionState}`);
const EDITABLE = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'];
let version = versions.find((v) => EDITABLE.includes(v.attributes.appStoreState ?? v.attributes.appVersionState));
const vAttrs = { versionString: VERSION, ...(meta.copyright ? { copyright: meta.copyright } : {}) };
if (version) version = (await asc('PATCH', `/v1/appStoreVersions/${version.id}`, { type: 'appStoreVersions', id: version.id, attributes: vAttrs })).data;
else if (!versions.some((v) => ['WAITING_FOR_REVIEW', 'IN_REVIEW'].includes(v.attributes.appStoreState)))
  version = (
    await asc('POST', '/v1/appStoreVersions', {
      type: 'appStoreVersions',
      attributes: { platform: 'IOS', ...vAttrs },
      relationships: { app: { data: { type: 'apps', id: APP_ID } } },
    })
  ).data;
if (!version) throw new Error('Версия уже на проверке Apple — менять нельзя, дождитесь ответа');
log(`Версия ${version.attributes.versionString} (${version.attributes.appStoreState ?? version.attributes.appVersionState})`);
if (!meta.copyright) todo.push('copyright (владелец прав) — mobile/store/app-store.json');

// 6. Тексты и скриншоты для каждого языка страницы
const vLocs = (await asc('GET', `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data;
const vText = { description: meta.description, keywords: meta.keywords, promotionalText: meta.promotionalText, supportUrl: meta.supportUrl };
if (!vLocs.some((l) => l.attributes.locale === meta.locale))
  vLocs.push(
    (
      await asc('POST', '/v1/appStoreVersionLocalizations', {
        type: 'appStoreVersionLocalizations',
        attributes: { locale: meta.locale, ...vText },
        relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } },
      })
    ).data,
  );

async function uploadScreenshots(locId) {
  const sets = (await asc('GET', `/v1/appStoreVersionLocalizations/${locId}/appScreenshotSets`)).data;
  let set = sets.find((s) => s.attributes.screenshotDisplayType === 'APP_IPHONE_67');
  if (!set)
    set = (
      await asc('POST', '/v1/appScreenshotSets', {
        type: 'appScreenshotSets',
        attributes: { screenshotDisplayType: 'APP_IPHONE_67' },
        relationships: { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: locId } } },
      })
    ).data;
  // заменяем целиком: старые снимки удаляем
  for (const s of (await asc('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data) await asc('DELETE', `/v1/appScreenshots/${s.id}`);
  for (const name of meta.screenshots) {
    const path = `mobile/store/screenshots/${name}`;
    const bytes = readFileSync(path);
    const shot = (
      await asc('POST', '/v1/appScreenshots', {
        type: 'appScreenshots',
        attributes: { fileName: name, fileSize: statSync(path).size },
        relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: set.id } } },
      })
    ).data;
    for (const op of shot.attributes.uploadOperations) {
      const headers = Object.fromEntries((op.requestHeaders || []).map((h) => [h.name, h.value]));
      const r = await fetch(op.url, { method: op.method, headers, body: bytes.subarray(op.offset, op.offset + op.length) });
      if (!r.ok) throw new Error(`загрузка ${name}: ${r.status}`);
    }
    await asc('PATCH', `/v1/appScreenshots/${shot.id}`, {
      type: 'appScreenshots',
      id: shot.id,
      attributes: { uploaded: true, sourceFileChecksum: createHash('md5').update(bytes).digest('hex') },
    });
  }
  log(`  скриншоты загружены: ${meta.screenshots.length}`);
}

for (const l of vLocs) {
  await asc('PATCH', `/v1/appStoreVersionLocalizations/${l.id}`, { type: 'appStoreVersionLocalizations', id: l.id, attributes: vText });
  log(`Тексты (${l.attributes.locale}) заполнены`);
  await uploadScreenshots(l.id);
}

// 7. Сведения для проверяющих: контакты — те же, что для TestFlight (заполнены в App Store Connect)
const beta = (await asc('GET', `/v1/apps/${APP_ID}/betaAppReviewDetail`)).data.attributes;
const notes =
  'Kaktus is a diary for participants of personal-development programs (Kazakhstan). Access is by a stream code issued by the program team; there is no public sign-up. ' +
  (REVIEW_CODE
    ? `To sign in: accept the documents, tap "Вступить по коду" (Join by code), enter the stream code ${REVIEW_CODE}, fill in any name and tap continue. The review stream approves members automatically. `
    : '') +
  'Steps are read from Apple Health only after the user taps "Подключить шаги" (read-only, step count only). ' +
  'Make Over AI features send photos to OpenAI only after a separate explicit consent screen. ' +
  'User content (statements, links to own Instagram posts in "Блог") is visible only inside a closed stream to its members and the program team, who moderate it. ' +
  'Account deletion: Профиль (Profile) → «Удалить аккаунт». Interface language: Russian.';
const rdAttrs = {
  contactFirstName: beta.contactFirstName,
  contactLastName: beta.contactLastName,
  contactPhone: beta.contactPhone,
  contactEmail: beta.contactEmail,
  demoAccountRequired: false,
  notes,
};
const rd = await asc('GET', `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`).catch(() => ({ data: null }));
if (rd.data) await asc('PATCH', `/v1/appStoreReviewDetails/${rd.data.id}`, { type: 'appStoreReviewDetails', id: rd.data.id, attributes: rdAttrs });
else
  await asc('POST', '/v1/appStoreReviewDetails', {
    type: 'appStoreReviewDetails',
    attributes: rdAttrs,
    relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } },
  });
log('Сведения для проверяющих заполнены');
if (!REVIEW_CODE) todo.push('код потока «Проверка Apple» (поле review_code при запуске)');

// 8. Сборка к версии
await asc('PATCH', `/v1/appStoreVersions/${version.id}/relationships/build`, { type: 'builds', id: build.id });
log(`Сборка ${build.attributes.version} прикреплена`);

// 9. Отправка на проверку
if (SUBMIT && todo.length) throw new Error(`Не отправлено: не хватает — ${todo.join('; ')}`);
if (SUBMIT) {
  const open = (await asc('GET', `/v1/reviewSubmissions?filter[app]=${APP_ID}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW`)).data[0];
  const sub =
    open ||
    (await asc('POST', '/v1/reviewSubmissions', { type: 'reviewSubmissions', attributes: { platform: 'IOS' }, relationships: { app: { data: { type: 'apps', id: APP_ID } } } })).data;
  const items = open ? (await asc('GET', `/v1/reviewSubmissions/${sub.id}/items`)).data : [];
  if (!items.length)
    await asc('POST', '/v1/reviewSubmissionItems', {
      type: 'reviewSubmissionItems',
      relationships: {
        reviewSubmission: { data: { type: 'reviewSubmissions', id: sub.id } },
        appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } },
      },
    });
  await asc('PATCH', `/v1/reviewSubmissions/${sub.id}`, { type: 'reviewSubmissions', id: sub.id, attributes: { submitted: true } });
  log('Отправлено на проверку Apple');
}

summary(
  `### App Store\n\n- Версия ${version.attributes.versionString}, сборка ${build.attributes.version}\n- ${SUBMIT ? 'Отправлено на проверку Apple' : 'Страница заполнена, на проверку не отправлено'}\n` +
    (todo.length ? `- Осталось: ${todo.join('; ')}\n` : '') +
    '- Вручную в App Store Connect: «Конфиденциальность приложения», «Цены и доступность» (бесплатно, Казахстан)\n',
);
if (todo.length) log(`::warning::Осталось: ${todo.join('; ')}`);
