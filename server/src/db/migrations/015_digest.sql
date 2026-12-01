-- Утренняя сводка команде: «кому написать, кого похвалить, сколько заявок». Одна в день на человека.
alter table users add column digest_enabled boolean not null default true;
alter table users add column digest_time text not null default '09:00';
create table digest_log (
  user_id uuid not null references users(id) on delete cascade,
  date date not null,
  primary key (user_id, date)
);
