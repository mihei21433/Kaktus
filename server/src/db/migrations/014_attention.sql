-- «Кому написать сегодня»: отметка команды «связались с участником» — убирает его из списка на два дня
create table attention_contacts (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references memberships(id) on delete cascade,
  moderator_id uuid references users(id) on delete set null,
  contacted_at timestamptz not null default now()
);
create index attention_contacts_membership_idx on attention_contacts (membership_id, contacted_at desc);
