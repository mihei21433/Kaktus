-- Make Over, этап 2: ИИ-разбор фото во внешнем сервисе (Anthropic) — только с отдельным согласием участника.
alter table makeover_profiles add column ai_consent_at timestamptz;

-- Каждый разбор: идёт в фоне (pending), затем готов (done) или не удался (failed). Рекомендации — гипотеза, решает тренер
create table makeover_ai (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references memberships(id) on delete cascade,
  model text not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  result jsonb,
  error text,
  created_at timestamptz not null default now()
);
create index makeover_ai_membership on makeover_ai (membership_id, created_at desc);

-- Счётчик обращений к ИИ для суточного лимита: без фото и ответов, поэтому не удаляется при отзыве согласия
create table makeover_ai_runs (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references memberships(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index makeover_ai_runs_membership on makeover_ai_runs (membership_id, created_at);

-- Согласия Make Over тоже в журнале согласий: на хранение фото и на передачу фото в ИИ
alter table consent_log drop constraint if exists consent_log_kind_check;
alter table consent_log add constraint consent_log_kind_check check (kind in ('participant', 'moderator', 'makeover_photos', 'makeover_ai'));
