/**
 * Статус «Кактуса» в App Store — только чтение, ничего не меняет.
 * Запуск: Actions → «TestFlight и App Store» → режим status.
 * Показывает версии и их состояние (ждёт проверки, на проверке, отклонено, в продаже), заявки на проверку и последние сборки.
 */
import { asc, summary } from './asc-lib.mjs';

const APP_ID = process.env.ASC_APP_ID;
const STATE = {
  PREPARE_FOR_SUBMISSION: 'готовится к отправке',
  WAITING_FOR_REVIEW: 'ждёт проверки Apple',
  IN_REVIEW: 'на проверке у Apple',
  PENDING_DEVELOPER_RELEASE: 'одобрено — ждёт, когда вы выпустите',
  PENDING_APPLE_RELEASE: 'одобрено — Apple выпускает',
  PROCESSING_FOR_APP_STORE: 'одобрено — публикуется',
  READY_FOR_SALE: 'опубликовано в App Store',
  READY_FOR_DISTRIBUTION: 'опубликовано в App Store',
  REJECTED: 'ОТКЛОНЕНО Apple',
  METADATA_REJECTED: 'ОТКЛОНЕНЫ тексты или скриншоты',
  DEVELOPER_REJECTED: 'снято с проверки',
  INVALID_BINARY: 'сборка не принята',
  UNRESOLVED_ISSUES: 'есть замечания Apple — смотрите App Store Connect',
  READY_FOR_REVIEW: 'отправлено на проверку',
  COMPLETE: 'проверка завершена',
  CANCELING: 'отменяется',
};
const ru = (s) => (s ? `${STATE[s] ?? s} (${s})` : '—');
const out = [];
const line = (s) => {
  console.log(s);
  out.push(s);
};

const versions = (await asc('GET', `/v1/apps/${APP_ID}/appStoreVersions?limit=5&fields[appStoreVersions]=versionString,appStoreState,appVersionState,createdDate,releaseType`)).data;
line('### Версии в App Store');
for (const v of versions) line(`- ${v.attributes.versionString}: ${ru(v.attributes.appVersionState ?? v.attributes.appStoreState)}`);

const subs = (await asc('GET', `/v1/reviewSubmissions?filter[app]=${APP_ID}&limit=5&fields[reviewSubmissions]=state,submittedDate`)).data;
line('### Заявки на проверку');
for (const s of subs) line(`- ${s.attributes.submittedDate ? new Date(s.attributes.submittedDate).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'не отправлена'}: ${ru(s.attributes.state)}`);

const builds = (await asc('GET', `/v1/builds?filter[app]=${APP_ID}&sort=-uploadedDate&limit=3&fields[builds]=version,processingState,expired,uploadedDate`)).data;
line('### Последние сборки');
for (const b of builds) line(`- сборка ${b.attributes.version}: ${b.attributes.processingState}${b.attributes.expired ? ', истекла' : ''}`);

summary(out.join('\n'));
