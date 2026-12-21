-- Вход для проверки Apple: отдельный поток с примерами данных, участник и координатор (коды выдаёт владелец в приложении)
create table app_review (
  id int primary key default 1 check (id = 1),
  stream_id uuid references streams(id) on delete set null,
  participant_id uuid references users(id) on delete set null,
  team_id uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);
