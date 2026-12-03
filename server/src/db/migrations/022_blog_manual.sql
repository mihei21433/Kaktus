-- «Блог» без Meta: участник сам добавляет ссылку на свой рилс или пост,
-- коллеги сами отмечают лайк и комментарий.
alter table ig_media add column source text not null default 'instagram' check (source in ('instagram', 'manual'));
create unique index ig_media_manual_link_idx on ig_media (lower(permalink)) where source = 'manual';
