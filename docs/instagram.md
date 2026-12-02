# Instagram для раздела «Блог»

«Блог» считает рилсы и посты участника и показывает, кто из команды прокомментировал и лайкнул.
Данные приходят из Instagram через официальный API Meta («Instagram API with Instagram Login»), только чтение.

Приложение в Meta остаётся **в режиме разработки**: подключиться могут только люди, добавленные в нём
тестировщиками. Для своего круга (друзья, команда) этого достаточно — проверка приложения и бизнеса Meta не нужна.

## Один раз: приложение в Meta (владелец, ~30 минут)

1. Зайти на **developers.facebook.com** через свой Facebook → **Get Started** → зарегистрироваться разработчиком
   (подтвердить телефон).
2. **My Apps → Create App** → «Other» / тип **Business** → имя `Kaktus`, своя почта → Create.
3. В приложении: **Add product → Instagram → Set up** → раздел **API setup with Instagram login**.
4. В блоке **Set up Instagram business login** → **Business login settings**:
   - **OAuth redirect URIs:** `https://api.vectorfamily.kz/v1/instagram/callback`
   - **Deauthorize callback URL:** `https://api.vectorfamily.kz/v1/instagram/deauthorize`
   - **Data deletion request URL:** `https://api.vectorfamily.kz/v1/instagram/data-deletion`
   - Save.
5. **App settings → Basic:** Privacy Policy URL — `https://app.vectorfamily.kz/legal/privacy`; категория — Lifestyle. Save.
6. На странице **API setup with Instagram login** вверху: **Instagram app ID** и **Instagram app secret**
   (кнопка Show). Это **не** «App ID» Facebook-приложения в Basic — нужны именно строки с «Instagram».
7. На сервере (как при установке, `ssh root@…`):
   ```
   cd /opt/kaktus/deploy && nano .env
   ```
   вписать в конец
   ```
   INSTAGRAM_APP_ID=…
   INSTAGRAM_APP_SECRET=…
   ```
   сохранить (Ctrl+O, Enter, Ctrl+X) и перезапустить:
   ```
   docker compose up -d
   ```
   Секрет никому не пересылать и в чат не вставлять.

## Каждый, кто будет пользоваться «Блогом»

1. Владелец: в Meta → приложение → **App roles → Roles → Add People → Instagram Tester** → ник человека.
2. Человек: Instagram → профиль → ☰ → **Настройки** → **Тип аккаунта и инструменты** → переключиться на
   **профессиональный → «Автор»** (бесплатно; можно вернуть обратно).
3. Человек: принять приглашение тестировщика — на компьютере **instagram.com → Настройки → «Приложения и сайты»
   → «Приглашения тестировщиков» → Принять** (в приложении Instagram этого пункта может не быть).
4. В «Кактусе»: **Блог → Подключить Instagram** → войти → «Разрешить».

## В потоке

Тренер или координатор: **Настройки потока → Разделы → «Блог (Instagram)»**. После этого у участников появится
вкладка «Блог», у команды — «Блог потока» на экране потока.

## Как это работает

- Сервер раз в 30 минут забирает у каждого подключённого новые рилсы и посты (сторис не считаются), а под
  публикациями последних 14 дней — комментарии; комментарии участников того же потока засчитываются как поддержка.
- Instagram не сообщает, кто лайкнул. Лайк коллеге: «Лента команды → Лайкнуть» → публикация открывается в
  Instagram → вернуться → «Поставили лайк? Да».
- Ключ доступа хранится зашифрованным и продлевается сам (действует 60 дней).
- «Отключить Instagram» в «Блоге» или отключение «Кактуса» в настройках Instagram удаляет полученные публикации.
