-- Архив потоков: поток пропадает из списков, вступить нельзя, напоминания не идут; данные сохраняются
alter table streams add column archived_at timestamptz;
alter table streams add column archived_by uuid references users(id) on delete set null;
