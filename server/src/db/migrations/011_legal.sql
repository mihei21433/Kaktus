-- Журнал принятых документов: кто, когда и какую редакцию принял (доказательство согласия)
create table consent_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('participant', 'moderator')),
  version text not null,
  accepted_at timestamptz not null default now()
);
create index consent_log_user_idx on consent_log (user_id, accepted_at);

-- Обязательство модератора о конфиденциальности: принятая редакция
alter table users add column mod_terms_version text;
alter table users add column mod_terms_accepted_at timestamptz;

-- Уже принятые согласия переносим в журнал
insert into consent_log (user_id, kind, version, accepted_at)
select id, 'participant', consent_version, coalesce(consent_accepted_at, created_at) from users where consent_version is not null;
