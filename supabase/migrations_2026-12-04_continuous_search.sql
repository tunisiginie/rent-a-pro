-- Run once in the Supabase SQL editor (also folded into schema.sql).
create table if not exists public.help_request_notes (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.help_requests (id) on delete cascade,
  body        text not null,
  source      text not null default 'text',
  created_at  timestamptz not null default now()
);
create index if not exists help_request_notes_request_idx on public.help_request_notes (request_id, created_at);
alter table public.help_request_notes enable row level security;
drop policy if exists "Help request notes readable by admin" on public.help_request_notes;
create policy "Help request notes readable by admin" on public.help_request_notes
  for select using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin));
alter table public.recruit_outreach add column if not exists followed_up_at timestamptz;
