-- «Блог»: вход через Facebook (единый вход Meta), сторис и подписчики.

alter table instagram_accounts add column login text not null default 'instagram' check (login in ('instagram', 'facebook'));
-- ID человека в Facebook (для запросов Meta «отключить» и «удалить данные» при входе через Facebook)
alter table instagram_accounts add column fb_user_id text;
alter table instagram_accounts add column followers_count int;
create index instagram_accounts_fb_idx on instagram_accounts (fb_user_id);

-- Сторис: из Instagram (живут 24 часа — сервер забирает их, пока видны) или по ссылке
alter table ig_media drop constraint ig_media_kind_check;
alter table ig_media add constraint ig_media_kind_check check (kind in ('reel', 'post', 'story'));
alter table ig_media add column views int;
alter table ig_media add column replies int;

-- Подписчики по дням — для роста за неделю, месяц и поток
create table ig_followers (
  user_id uuid not null references users(id) on delete cascade,
  day date not null,
  followers int not null,
  primary key (user_id, day)
);
