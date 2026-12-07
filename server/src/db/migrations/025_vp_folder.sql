-- Папка VP: разделы с полезной информацией программы. Видят все, меняют тренер и владелец.
create table folder_sections (
  id uuid primary key default gen_random_uuid(),
  position int not null,
  title text not null,
  body text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id) on delete set null
);
