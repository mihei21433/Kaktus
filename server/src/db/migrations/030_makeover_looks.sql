-- Make Over, этап 3: примерка образа — новые причёска, макияж или груминг, стиль на фото участника.
-- Фото уходят в сервис генерации изображений (Google Gemini) только с отдельного согласия.
alter table makeover_profiles add column looks_consent_at timestamptz;

create table makeover_looks (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references memberships(id) on delete cascade,
  kind text not null check (kind in ('hair', 'face', 'style')),
  -- что выбрал участник (тексты вариантов) и подпись для экрана
  options jsonb not null,
  label text not null,
  model text not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  file_path text,
  error text,
  -- «мой выбор»: участник отмечает понравившиеся варианты для тренера и мастера
  chosen boolean not null default false,
  created_at timestamptz not null default now()
);
create index makeover_looks_membership on makeover_looks (membership_id, created_at desc);

-- Счётчик обращений к ИИ общий: разборы (analysis) и картинки (look)
alter table makeover_ai_runs add column kind text not null default 'analysis' check (kind in ('analysis', 'look'));

alter table consent_log drop constraint if exists consent_log_kind_check;
alter table consent_log add constraint consent_log_kind_check check (kind in ('participant', 'moderator', 'makeover_photos', 'makeover_ai', 'makeover_looks'));
