-- Выполнить целиком в Supabase → SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  role text not null default 'user' check (role in ('user','admin')),
  is_banned boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '',
  image_url text,
  created_at timestamptz not null default now(),
  constraint post_has_content check (length(trim(content)) > 0 or image_url is not null)
);

create table if not exists public.likes (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(post_id,user_id)
);

create table if not exists public.reels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_url text not null,
  caption text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.communities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text default '',
  created_at timestamptz not null default now()
);

create table if not exists public.community_members (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(community_id,user_id)
);

-- Создаём профиль автоматически при регистрации.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare desired_username text;
begin
  desired_username := coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), 'user_' || substr(new.id::text,1,8));
  insert into public.profiles(id,username) values(new.id,desired_username);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin'); $$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and is_banned = false); $$;

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.likes enable row level security;
alter table public.reels enable row level security;
alter table public.communities enable row level security;
alter table public.community_members enable row level security;

-- Profiles: authenticated users can view profiles; users cannot grant themselves admin.
create policy "profiles readable by authenticated" on public.profiles for select to authenticated using (true);
create policy "user can update own username" on public.profiles for update to authenticated
using (id = auth.uid() or public.is_admin())
with check ((id = auth.uid() and role = 'user' and is_banned = false) or public.is_admin());
-- Admin can update any profile (including ban state) via separate policy.
create policy "admin updates profiles" on public.profiles for update to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "active users read posts" on public.posts for select to authenticated using (public.is_active_user());
create policy "active users create own posts" on public.posts for insert to authenticated with check (user_id = auth.uid() and public.is_active_user());
create policy "owners or admins delete posts" on public.posts for delete to authenticated using (user_id = auth.uid() or public.is_admin());

create policy "active users read likes" on public.likes for select to authenticated using (public.is_active_user());
create policy "users like as self" on public.likes for insert to authenticated with check (user_id = auth.uid() and public.is_active_user());
create policy "users remove own likes" on public.likes for delete to authenticated using (user_id = auth.uid() or public.is_admin());

create policy "active users read reels" on public.reels for select to authenticated using (public.is_active_user());
create policy "active users upload own reels" on public.reels for insert to authenticated with check (user_id = auth.uid() and public.is_active_user());
create policy "owners or admins delete reels" on public.reels for delete to authenticated using (user_id = auth.uid() or public.is_admin());

create policy "active users read communities" on public.communities for select to authenticated using (public.is_active_user());
create policy "active users create communities" on public.communities for insert to authenticated with check (owner_id = auth.uid() and public.is_active_user());
create policy "owners or admins delete communities" on public.communities for delete to authenticated using (owner_id = auth.uid() or public.is_admin());

create policy "active users read memberships" on public.community_members for select to authenticated using (public.is_active_user());
create policy "users join as self" on public.community_members for insert to authenticated with check (user_id = auth.uid() and public.is_active_user());
create policy "users leave own memberships" on public.community_members for delete to authenticated using (user_id = auth.uid() or public.is_admin());

-- Storage buckets. Public URLs simplify this student prototype; access to writes is restricted by folder/user ID.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values
 ('post-media','post-media',true,10485760,array['image/jpeg','image/png','image/webp','image/gif']),
 ('reels','reels',true,104857600,array['video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;

create policy "authenticated can view post media" on storage.objects for select to authenticated using (bucket_id in ('post-media','reels'));
create policy "users upload own media folder" on storage.objects for insert to authenticated
with check (bucket_id in ('post-media','reels') and (storage.foldername(name))[1] = auth.uid()::text and public.is_active_user());
create policy "owners or admins delete own media" on storage.objects for delete to authenticated
using ((bucket_id in ('post-media','reels') and (storage.foldername(name))[1] = auth.uid()::text) or public.is_admin());

-- После регистрации своего аккаунта назначьте ему администратора вручную:
-- update public.profiles set role = 'admin' where username = 'ВАШ_USERNAME';
