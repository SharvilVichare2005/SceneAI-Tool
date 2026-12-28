-- Fresh installations only. Review existing triggers and policies before migrating.
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  avatar_url TEXT,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now()) NOT NULL
);


alter table public.profiles enable row level security;
revoke insert,update,delete on public.profiles from anon,authenticated;
grant select on public.profiles to authenticated;
grant select,update on public.profiles to service_role;
create function public.scene_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles where id=auth.uid() and role='admin')
$$;
create policy profile_read on public.profiles for select to authenticated using(id=auth.uid() or public.scene_admin());
create function public.sync_scene_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.profiles(id,email,full_name,avatar_url)
 values(new.id,new.email,new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'avatar_url')
 on conflict(id) do update set email=excluded.email,full_name=excluded.full_name,avatar_url=excluded.avatar_url;
 return new;
end $$;
create trigger sync_scene_profile after insert or update on auth.users for each row execute function public.sync_scene_profile();
create table public.scene_projects(
 id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references auth.users on delete cascade,
 name text not null check(length(name) between 1 and 100), assets jsonb not null default '[]', updated_at timestamptz not null default now());
create index scene_owner on public.scene_projects(owner,updated_at desc);
alter table public.scene_projects enable row level security;
grant select,insert,update,delete on public.scene_projects to authenticated;
create policy own_projects on public.scene_projects for all to authenticated using(owner=auth.uid()) with check(owner=auth.uid());
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('images','images',false,10485760,array['image/jpeg','image/png','image/webp']) on conflict do nothing;
create policy own_images on storage.objects for all to authenticated using(bucket_id='images' and (storage.foldername(name))[1]=auth.uid()::text) with check(bucket_id='images' and (storage.foldername(name))[1]=auth.uid()::text);
