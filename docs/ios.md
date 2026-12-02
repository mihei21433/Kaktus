# iPhone

## Сейчас: веб-версия — https://app.vectorfamily.kz

Тот же «Кактус», открывается в Safari. Чтобы он выглядел и запускался как приложение:
**«Поделиться» → «На экран „Домой“»** (подсказка появляется сама при первом входе).

Работает всё, кроме пуш-уведомлений (их на iPhone даст TestFlight или отдельная доработка веб-пушей).
Запись голоса — пока экран включён; при сворачивании Safari останавливает запись.

Обновляется сама: каждое изменение в `main` после автотестов собирается в ветку `production-web`,
сервер забирает её раз в 2 минуты (`deploy/auto-update.sh`). Файлы сайта — только код приложения,
данных участников в них нет; данные — на сервере в Казахстане.

Один раз: в hoster.kz → «Управление ресурсными записями» добавить **A-запись `app` → 89.126.200.90**
(так же, как `api`). Сертификат HTTPS Caddy выпустит сам.

## Настоящее приложение: TestFlight и App Store

Аккаунт Apple Developer Program оплачен. Приложение для iPhone уже подготовлено:
шаги из «Здоровья» (iPhone и Apple Watch; вручную введённые не учитываются), пуш-уведомления,
обновления по воздуху (канал `preview`, версия среды iOS закреплена — `ios.runtimeVersion` в `mobile/app.json`).

### Один раз — после того как Apple активирует аккаунт (письмо «Welcome to the Apple Developer Program»)

1. **Team ID.** developer.apple.com → Account → Membership details → **Team ID** (10 символов).
2. **Ключ App Store Connect** (сборки без пароля Apple ID). appstoreconnect.apple.com →
   **Users and Access → Integrations → App Store Connect API → Team Keys → «+»**:
   имя «GitHub Kaktus», доступ **Admin** → Generate. Скачайте файл `AuthKey_XXXX.p8`
   (скачать можно только один раз!). Запишите **Key ID** и **Issuer ID** (вверху страницы).
3. **Секреты GitHub.** Репозиторий → Settings → Secrets and variables → Actions → **New repository secret**:

   | Имя | Что вставить |
   |---|---|
   | `ASC_API_KEY` | всё содержимое файла `.p8` (открыть в Блокноте, Ctrl+A, Ctrl+C) |
   | `ASC_KEY_ID` | Key ID |
   | `ASC_ISSUER_ID` | Issuer ID |
   | `APPLE_TEAM_ID` | Team ID |

   В чат и в код эти значения не вставлять.
4. **Первая сборка.** Actions → **«Сборка iPhone»** → Run workflow. Сборка сама зарегистрирует
   идентификатор `app.kaktus.mobile` с HealthKit и пушами, создаст сертификаты. 20–60 минут.
5. **Приложение в App Store Connect.** My Apps → «+» → New App: iOS, имя «Кактус» (если занято —
   «Кактус — Vector»), язык «Русский», Bundle ID `app.kaktus.mobile`, SKU `kaktus`.
   В карточке приложения: App Information → **Apple ID** (число) — это не секрет.
6. **Номер приложения** (уже вписан: `6841969410`) — `mobile/eas.json` → `submit.production.ios.ascAppId`; было в переменной GitHub
   `ASC_APP_ID` = это число. Дальше каждая «Сборка iPhone» сама отправляет сборку в TestFlight.

### TestFlight
App Store Connect → приложение → TestFlight → **Internal Testing** → добавить себя и тестировщиков
(до 100 человек из команды App Store Connect, проверка Apple не нужна). Тестировщики ставят
приложение **TestFlight** из App Store и получают приглашение на почту.
Внешние тестировщики (по ссылке, до 10 000) — после короткой проверки Apple.

### Публикация в App Store
Тексты, ответы на вопросы о конфиденциальности и заметки для проверяющих — в [app-store.md](app-store.md).
