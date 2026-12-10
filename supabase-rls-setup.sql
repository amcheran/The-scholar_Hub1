-- ====================================================================
-- ScholarHub Supabase Schema, Trigger & Row Level Security (RLS) Setup
-- Run this in the Supabase Dashboard -> SQL Editor
-- ====================================================================

-- 1. USER PROFILES TABLE & AUTOMATIC TRIGGER
-- --------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  gpa numeric(3, 2) default 0,
  major text default '',
  education_level text default 'Undergraduate',
  updated_at timestamptz default now()
);

-- Ensure RLS is enabled on profiles
alter table public.profiles enable row level security;

-- Drop existing policies if any exist
drop policy if exists "Users can view their own profile." on public.profiles;
drop policy if exists "Users can insert their own profile." on public.profiles;
drop policy if exists "Users can update their own profile." on public.profiles;

-- Policy: SELECT (Users can read their own profile row)
create policy "Users can view their own profile."
  on public.profiles for select
  using (auth.uid() = id);

-- Policy: INSERT (Users can create their initial profile)
create policy "Users can insert their own profile."
  on public.profiles for insert
  with check (auth.uid() = id);

-- Policy: UPDATE (Users can update their GPA, major, education stage)
create policy "Users can update their own profile."
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Automatic profile provisioning trigger on new auth.users signup
-- (Ensures profile row is created immediately even when email confirmation is enabled)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, gpa, major, education_level, updated_at)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1), 'Scholar'),
    0,
    '',
    'Undergraduate',
    now()
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(nullif(public.profiles.full_name, ''), excluded.full_name),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- 2. SAVED APPLICATIONS / BOOKMARKS TABLE
-- --------------------------------------------------------------------
-- Ensure RLS is enabled on saved_applications
alter table public.saved_applications enable row level security;

-- Drop existing policies if any exist
drop policy if exists "Users can view their own saved applications." on public.saved_applications;
drop policy if exists "Users can insert their own saved applications." on public.saved_applications;
drop policy if exists "Users can update their own saved applications." on public.saved_applications;
drop policy if exists "Users can delete their own saved applications." on public.saved_applications;

-- Policy: SELECT (Users can only read their own bookmarked applications)
create policy "Users can view their own saved applications."
  on public.saved_applications for select
  using (auth.uid() = user_id);

-- Policy: INSERT (Users can only insert bookmarks for their own user_id)
create policy "Users can insert their own saved applications."
  on public.saved_applications for insert
  with check (auth.uid() = user_id);

-- Policy: UPDATE (Essential for updating Tracker status e.g. In Progress/Submitted and notes)
create policy "Users can update their own saved applications."
  on public.saved_applications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Policy: DELETE (Users can remove their own saved applications)
create policy "Users can delete their own saved applications."
  on public.saved_applications for delete
  using (auth.uid() = user_id);
