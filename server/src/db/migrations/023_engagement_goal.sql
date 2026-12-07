-- Пятая сфера «Вовлечение»: цель потока во всех неархивных потоках (если такой ещё нет) и цель у их участников
insert into stream_goals (stream_id, title, color, hint, position)
select s.id, 'Вовлечение', '#2EC4B6', 'Кого вовлекаете: приглашения, встречи, участие в команде',
       (select coalesce(max(position), -1) + 1 from stream_goals where stream_id = s.id)
from streams s
where s.archived_at is null
  and not exists (select 1 from stream_goals sg where sg.stream_id = s.id and sg.title ilike '%вовлеч%');

insert into goals (id, membership_id, title, color, hint, position, stream_goal_id)
select gen_random_uuid(), m.id, sg.title, sg.color, sg.hint, sg.position, sg.id
from stream_goals sg
join streams s on s.id = sg.stream_id and s.archived_at is null
join memberships m on m.stream_id = sg.stream_id and m.status in ('approved', 'blocked')
where sg.title = 'Вовлечение' and sg.enabled
  and not exists (select 1 from goals g where g.membership_id = m.id and g.stream_goal_id = sg.id);
