-- JellyFlow database schema. Run in the Supabase SQL editor (safe to re-run).
-- Auth is Firebase: `owner`, "editorId" and "viewerId" hold Firebase uids.
-- The Next.js server is the only client of these tables (service role key).
-- RLS is on with no policies, so the browser's publishable key gets no table access at all.

create table if not exists public.workspace (
  id uuid primary key default gen_random_uuid(),
  owner text not null,
  name text not null default 'New Project',
  "editorId" text[] not null default '{}',
  "viewerId" text[] not null default '{}',
  "last edited" timestamptz default now(),
  data jsonb not null default '{}'::jsonb -- { backgroundColor?: "#AARRGGBB", isStarred: bool }
);

create table if not exists public.canvas_objects (
  id uuid primary key,
  workspace_id uuid not null references public.workspace(id) on delete cascade,
  object jsonb not null
);

-- Upgrade from the earlier Supabase Auth version (no-ops on a fresh database).
drop policy if exists "workspace read" on public.workspace;
drop policy if exists "workspace insert" on public.workspace;
drop policy if exists "workspace update" on public.workspace;
drop policy if exists "workspace delete" on public.workspace;
drop policy if exists "objects read" on public.canvas_objects;
drop policy if exists "objects write" on public.canvas_objects;
drop policy if exists "profile read" on storage.objects;
drop policy if exists "profile write" on storage.objects;
drop function if exists public.can_view(uuid);
drop function if exists public.can_edit(uuid);
alter table public.workspace drop constraint if exists workspace_owner_fkey;
alter table public.workspace alter column owner drop default;
alter table public.workspace alter column owner type text;

create index if not exists workspace_owner_idx on public.workspace(owner);
create index if not exists canvas_objects_workspace_idx on public.canvas_objects(workspace_id);

-- Bump "last edited" whenever a canvas object changes.
create or replace function public.touch_workspace() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.workspace set "last edited" = now()
  where id = coalesce(new.workspace_id, old.workspace_id);
  return null;
end $$;

drop trigger if exists canvas_objects_touch on public.canvas_objects;
create trigger canvas_objects_touch after insert or update or delete on public.canvas_objects
for each row execute function public.touch_workspace();

alter table public.workspace enable row level security;
alter table public.canvas_objects enable row level security;

-- Newer Supabase projects don't auto-grant new tables to the API roles: grant the server's
-- role explicitly, and make sure the browser roles have nothing.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.workspace, public.canvas_objects to service_role;
revoke all on public.workspace, public.canvas_objects from anon, authenticated;

-- AI copilot: per-user daily spend, checked against AI_DAILY_CAP_USD before each model call.
create table if not exists public.ai_usage (
  uid text not null,
  day date not null,
  spent_usd numeric(12, 6) not null default 0,
  requests integer not null default 0,
  tokens integer not null default 0,
  primary key (uid, day)
);
alter table public.ai_usage enable row level security;
grant select, insert, update, delete on public.ai_usage to service_role;
revoke all on public.ai_usage from anon, authenticated;

-- Atomic add, so two drawings at once can't both read the old total.
create or replace function public.add_ai_usage(p_uid text, p_day date, p_cost numeric, p_tokens integer)
returns table (spent_usd numeric, requests integer)
language sql security definer set search_path = public as $$
  insert into public.ai_usage as u (uid, day, spent_usd, requests, tokens)
  values (p_uid, p_day, p_cost, 1, p_tokens)
  on conflict (uid, day) do update
    set spent_usd = u.spent_usd + excluded.spent_usd, requests = u.requests + 1, tokens = u.tokens + excluded.tokens
  returning u.spent_usd, u.requests;
$$;
revoke all on function public.add_ai_usage(text, date, numeric, integer) from public, anon, authenticated;
grant execute on function public.add_ai_usage(text, date, numeric, integer) to service_role;

-- Sharing: a join code per board, what the link does, and access requests waiting for the owner.
-- link_access: 'restricted' (only people added), 'anyone' (the link joins as link_role),
-- 'approval' (the link sends a request the owner approves).
alter table public.workspace add column if not exists share_code text;
alter table public.workspace add column if not exists link_access text not null default 'restricted';
alter table public.workspace add column if not exists link_role text not null default 'viewer';
alter table public.workspace drop constraint if exists workspace_link_access_check;
alter table public.workspace add constraint workspace_link_access_check check (link_access in ('restricted', 'anyone', 'approval'));
alter table public.workspace drop constraint if exists workspace_link_role_check;
alter table public.workspace add constraint workspace_link_role_check check (link_role in ('viewer', 'editor'));
create unique index if not exists workspace_share_code_idx on public.workspace(share_code);
-- "Shared with me" looks boards up by member uid.
create index if not exists workspace_editors_idx on public.workspace using gin("editorId");
create index if not exists workspace_viewers_idx on public.workspace using gin("viewerId");

create table if not exists public.join_request (
  workspace_id uuid not null references public.workspace(id) on delete cascade,
  uid text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, uid)
);
create index if not exists join_request_uid_idx on public.join_request(uid);
alter table public.join_request enable row level security;
grant select, insert, update, delete on public.join_request to service_role;
revoke all on public.join_request from anon, authenticated;

-- Add, move or (p_role null) remove a member in one UPDATE, so two people joining at once
-- can't overwrite each other's array change. The owner is never added as a member.
create or replace function public.set_workspace_member(p_id uuid, p_uid text, p_role text)
returns void language sql security definer set search_path = public as $$
  update public.workspace set
    "editorId" = case when p_role = 'editor' then array_append(array_remove("editorId", p_uid), p_uid) else array_remove("editorId", p_uid) end,
    "viewerId" = case when p_role = 'viewer' then array_append(array_remove("viewerId", p_uid), p_uid) else array_remove("viewerId", p_uid) end
  where id = p_id and owner <> p_uid;
$$;
revoke all on function public.set_workspace_member(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_workspace_member(uuid, text, text) to service_role;

-- Profile pictures: public read through the bucket URL. Only the server uploads.
insert into storage.buckets (id, name, public) values ('profile', 'profile', true)
on conflict (id) do nothing;
