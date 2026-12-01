-- Рейтинг шагов: участник может скрыть себя из рейтинга потока
alter table users add column hide_from_rating boolean not null default false;
