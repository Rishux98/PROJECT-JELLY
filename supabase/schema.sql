-- JellyFlow database schema. Run once in the Supabase SQL editor.

create table if not exists public.workspace (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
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

-- Row level security
alter table public.workspace enable row level security;
alter table public.canvas_objects enable row level security;

create or replace function public.can_view(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace w where w.id = ws and (
    w.owner = auth.uid() or auth.uid()::text = any(w."editorId") or auth.uid()::text = any(w."viewerId")));
$$;

create or replace function public.can_edit(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace w where w.id = ws and (
    w.owner = auth.uid() or auth.uid()::text = any(w."editorId")));
$$;

drop policy if exists "workspace read" on public.workspace;
drop policy if exists "workspace insert" on public.workspace;
drop policy if exists "workspace update" on public.workspace;
drop policy if exists "workspace delete" on public.workspace;
create policy "workspace read" on public.workspace for select using (public.can_view(id));
create policy "workspace insert" on public.workspace for insert with check (owner = auth.uid());
create policy "workspace update" on public.workspace for update using (public.can_edit(id));
create policy "workspace delete" on public.workspace for delete using (owner = auth.uid());

drop policy if exists "objects read" on public.canvas_objects;
drop policy if exists "objects write" on public.canvas_objects;
create policy "objects read" on public.canvas_objects for select using (public.can_view(workspace_id));
create policy "objects write" on public.canvas_objects for all
  using (public.can_edit(workspace_id)) with check (public.can_edit(workspace_id));

-- Profile pictures: public bucket, each user writes only under their own folder "<uid>/..."
insert into storage.buckets (id, name, public) values ('profile', 'profile', true)
on conflict (id) do nothing;

drop policy if exists "profile read" on storage.objects;
drop policy if exists "profile write" on storage.objects;
create policy "profile read" on storage.objects for select using (bucket_id = 'profile');
create policy "profile write" on storage.objects for all
  using (bucket_id = 'profile' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'profile' and (storage.foldername(name))[1] = auth.uid()::text);
