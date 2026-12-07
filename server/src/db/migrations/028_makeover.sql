-- Make Over: трансформация внешности. Фото по контрольным дням, цветотип, план WOW 14, индекс образа.
-- Дата старта Make Over у потока (с неё считаются дни плана) и план потока (null — стандартный WOW 14).
alter table streams add column makeover_start date;
alter table streams add column makeover_plan jsonb;

-- Профиль участника: согласие на фото и цветотип (предварительный — по тесту; подтверждает тренер)
create table makeover_profiles (
  membership_id uuid primary key references memberships(id) on delete cascade,
  photo_consent_at timestamptz,
  season text,
  season_confirmed boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Фото: на каждый контрольный день по одному кадру каждого вида
create table makeover_photos (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references memberships(id) on delete cascade,
  checkpoint int not null check (checkpoint in (1, 14, 30, 60, 90)),
  shot text not null check (shot in ('front', 'profile', 'full')),
  file_path text not null,
  mime text not null,
  size int not null,
  created_at timestamptz not null default now(),
  unique (membership_id, checkpoint, shot)
);

-- Отметки плана WOW 14: день и номер пункта
create table makeover_done (
  membership_id uuid not null references memberships(id) on delete cascade,
  day int not null check (day between 1 and 14),
  item int not null check (item between 0 and 19),
  done_at timestamptz not null default now(),
  primary key (membership_id, day, item)
);

-- Индекс образа: тренер отмечает по направлениям на контрольных днях (0 — пока нет, 1 — в процессе, 2 — получилось)
create table makeover_marks (
  membership_id uuid not null references memberships(id) on delete cascade,
  area text not null,
  checkpoint int not null check (checkpoint in (14, 30, 60, 90)),
  level int not null check (level between 0 and 2),
  set_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (membership_id, area, checkpoint)
);
