-- Глобальные цели потока под модератора: включить/выключить, обязательность, можно ли менять результат
alter table stream_goals add column enabled boolean not null default true;
alter table stream_goals add column required boolean not null default false;
alter table stream_goals add column editable boolean not null default true;
-- Может ли участник создавать свои цели
alter table streams add column allow_custom_goals boolean not null default true;
-- Цель участника помнит, из какой цели потока она создана: переименование и выключение доходят до участников
alter table goals add column stream_goal_id uuid references stream_goals(id) on delete set null;
update goals g set stream_goal_id = sg.id
from memberships m, stream_goals sg
where g.membership_id = m.id and sg.stream_id = m.stream_id and sg.title = g.title and not g.custom and g.stream_goal_id is null;
