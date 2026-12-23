-- Проверка нагрузки (кнопка владельца): временные скрытые потоки помечаются is_test и удаляются после проверки
alter table streams add column is_test boolean not null default false;
create table load_test (
  id int primary key default 1 check (id = 1),
  status text not null default 'idle',
  owner_id uuid references users(id) on delete set null,
  params jsonb not null default '{}',
  user_ids uuid[] not null default '{}',
  progress jsonb,
  result jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
