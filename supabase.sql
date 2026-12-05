-- Run once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
create table if not exists public.events (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.tokens (
  token text primary key,
  event_id text not null references public.events(id) on delete cascade
);

-- Lock the tables: with RLS on and NO policies, the public anon key can read/write nothing.
-- Only the server (service_role key) can touch them, so draw results stay private.
alter table public.events enable row level security;
alter table public.tokens enable row level security;

-- Some projects don't auto-grant table access to service_role; the server needs it.
grant select, insert, update, delete on public.events, public.tokens to service_role;
