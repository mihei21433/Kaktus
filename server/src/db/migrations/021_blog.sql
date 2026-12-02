-- «Блог»: Instagram участника (через Meta, только чтение), его рилсы и посты, поддержка команды.

-- Подключённый Instagram. Ключ доступа хранится зашифрованным (AES-GCM, ключ — из секрета сервера).
create table instagram_accounts (
  user_id uuid primary key references users(id) on delete cascade,
  ig_user_id text not null unique,
  username text not null,
  account_type text,
  token_enc text not null,
  token_expires_at timestamptz not null,
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error text
);
create index instagram_accounts_username_idx on instagram_accounts (lower(username));

-- Публикации: рилсы и посты (сторис не храним)
create table ig_media (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('reel', 'post')),
  permalink text not null,
  published_at timestamptz not null,
  like_count int,
  comments_count int,
  synced_at timestamptz not null default now()
);
create index ig_media_user_idx on ig_media (user_id, published_at desc);

-- Поддержка команды: комментарий (найден в Instagram) или лайк (поставлен через «Кактус» / подтверждён участником)
create table ig_support (
  media_id text not null references ig_media(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('comment', 'like')),
  source text not null check (source in ('instagram', 'self')),
  created_at timestamptz not null default now(),
  primary key (media_id, user_id, kind)
);
create index ig_support_user_idx on ig_support (user_id, kind);
