-- Роли. Платформа: владелец (все права, назначает тренеров) и тренеры (видят все потоки, создают потоки).
-- Поток: координатор (выше) и модератор. Права в потоке у всех ролей одинаково полные; различие — кого можно назначать.
alter table users add column platform_role text check (platform_role in ('owner', 'trainer'));

alter table stream_moderators drop constraint if exists stream_moderators_role_check;
update stream_moderators set role = 'coordinator' where role = 'owner';
alter table stream_moderators add constraint stream_moderators_role_check check (role in ('coordinator', 'moderator'));

-- Владелец платформы — аккаунт с телефоном владельца; если такого нет — самый первый модератор
update users set platform_role = 'owner' where phone = '+77773838336' or contact_phone = '+77773838336';
update users set platform_role = 'owner'
where id = (select id from users where is_moderator order by created_at limit 1)
  and not exists (select 1 from users where platform_role = 'owner');
-- Кто уже создавал потоки — тренеры
update users set platform_role = 'trainer' where platform_role is null and id in (select owner_id from streams);
