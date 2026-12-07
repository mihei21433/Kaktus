-- Обратная связь команды на утреннее заявление: реакция и/или короткий ответ.
alter table statements add column reaction text;
alter table statements add column reply text;
alter table statements add column reply_by uuid references users(id) on delete set null;
alter table statements add column replied_at timestamptz;
