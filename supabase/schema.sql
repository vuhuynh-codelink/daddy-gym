create table public.gym_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  settings jsonb not null check (jsonb_typeof(settings) = 'object')
);

create table public.gym_workout_sets (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (length(btrim(id)) between 1 and 140),
  date date not null,
  "dayId" text not null check (length(btrim("dayId")) between 1 and 140),
  "dayName" text not null check (length(btrim("dayName")) between 1 and 140),
  "exerciseId" text not null check (length(btrim("exerciseId")) between 1 and 140),
  name text not null check (length(btrim(name)) between 1 and 140),
  muscle text not null check (muscle in ('Ngực','Lưng','Vai','Tay trước','Tay sau','Đùi trước','Đùi sau','Mông','Bắp chân','Bụng','Khác')),
  weight numeric not null check (weight between 0 and 1500),
  reps integer not null check (reps between 1 and 300),
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table public.gym_food_entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (length(btrim(id)) between 1 and 140),
  date date not null,
  name text not null check (length(btrim(name)) between 1 and 140),
  meal integer not null check (meal between 0 and 3),
  amount text not null check (length(amount) <= 140),
  p numeric not null check (p between 0 and 3000),
  c numeric not null check (c between 0 and 3000),
  f numeric not null check (f between 0 and 3000),
  planned boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create index gym_workout_sets_user_date on public.gym_workout_sets (user_id, date);
create index gym_food_entries_user_date on public.gym_food_entries (user_id, date);

alter table public.gym_profiles enable row level security;
alter table public.gym_workout_sets enable row level security;
alter table public.gym_food_entries enable row level security;

revoke all on public.gym_profiles, public.gym_workout_sets, public.gym_food_entries from public, anon, authenticated;
grant select, insert, update on public.gym_profiles to authenticated;
grant select, insert, update, delete on public.gym_workout_sets, public.gym_food_entries to authenticated;

create policy gym_own_profile on public.gym_profiles for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy gym_own_sets on public.gym_workout_sets for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy gym_own_food on public.gym_food_entries for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create function public.gym_load_data()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with account as (select auth.uid() as id)
  select jsonb_build_object(
    'revision', coalesce(profile.revision, 0),
    'settings', profile.settings,
    'workouts', coalesce((
      select jsonb_agg(to_jsonb(w) - 'user_id' - 'created_at' order by w.created_at, w.id)
      from public.gym_workout_sets w where w.user_id = account.id
    ), '[]'::jsonb),
    'foods', coalesce((
      select jsonb_agg(to_jsonb(food_entry) - 'user_id' - 'created_at' order by food_entry.created_at, food_entry.id)
      from public.gym_food_entries food_entry where food_entry.user_id = account.id
    ), '[]'::jsonb)
  )
  from account left join public.gym_profiles profile on profile.user_id = account.id
$$;

create function public.gym_save_data(
  expected_revision bigint,
  new_settings jsonb,
  set_upserts jsonb,
  deleted_sets text[],
  food_upserts jsonb,
  deleted_foods text[]
)
returns bigint
language plpgsql security invoker
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  next_revision bigint;
begin
  if account_id is null then
    raise insufficient_privilege using message = 'Sign in required';
  end if;

  if expected_revision = 0 then
    insert into public.gym_profiles (user_id, revision, settings)
    values (account_id, 1, new_settings)
    on conflict (user_id) do nothing
    returning revision into next_revision;
  else
    update public.gym_profiles
    set revision = revision + 1, settings = new_settings
    where user_id = account_id and revision = expected_revision
    returning revision into next_revision;
  end if;

  if next_revision is null then
    raise sqlstate 'PT409' using message = 'Gym data changed on another device';
  end if;

  delete from public.gym_workout_sets where user_id = account_id and id = any(deleted_sets);
  insert into public.gym_workout_sets (user_id, id, date, "dayId", "dayName", "exerciseId", name, muscle, weight, reps)
  select account_id, w.id, w.date, w."dayId", w."dayName", w."exerciseId", w.name, w.muscle, w.weight, w.reps
  from jsonb_populate_recordset(null::public.gym_workout_sets, set_upserts) w
  on conflict (user_id, id) do update set
    date = excluded.date, "dayId" = excluded."dayId", "dayName" = excluded."dayName", "exerciseId" = excluded."exerciseId",
    name = excluded.name, muscle = excluded.muscle, weight = excluded.weight, reps = excluded.reps;

  delete from public.gym_food_entries where user_id = account_id and id = any(deleted_foods);
  insert into public.gym_food_entries (user_id, id, date, name, meal, amount, p, c, f, planned)
  select account_id, f.id, f.date, f.name, f.meal, f.amount, f.p, f.c, f.f, coalesce(f.planned, false)
  from jsonb_populate_recordset(null::public.gym_food_entries, food_upserts) f
  on conflict (user_id, id) do update set
    date = excluded.date, name = excluded.name, meal = excluded.meal, amount = excluded.amount,
    p = excluded.p, c = excluded.c, f = excluded.f, planned = excluded.planned;

  return next_revision;
end;
$$;

revoke execute on function public.gym_load_data() from public, anon, authenticated;
revoke execute on function public.gym_save_data(bigint, jsonb, jsonb, text[], jsonb, text[]) from public, anon, authenticated;
grant execute on function public.gym_load_data() to authenticated;
grant execute on function public.gym_save_data(bigint, jsonb, jsonb, text[], jsonb, text[]) to authenticated;

-- A private bucket stores four optional thumbnail files per Supabase account.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gym-thumbnails', 'gym-thumbnails', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create policy gym_thumbnail_owner on storage.objects
for all to authenticated
using (
  bucket_id = 'gym-thumbnails'
  and storage.foldername(name) = array[(select auth.uid())::text]
  and storage.filename(name) in ('default', 'chest', 'back', 'legs')
)
with check (
  bucket_id = 'gym-thumbnails'
  and storage.foldername(name) = array[(select auth.uid())::text]
  and storage.filename(name) in ('default', 'chest', 'back', 'legs')
);

-- Shared profiles are app records with no Auth account. Existing account-backed profiles retain their owner.
alter table public.gym_profiles
  add column shared_name text unique check (shared_name in ('Vũ','Hiệp')),
  add column auth_user_id uuid unique references auth.users(id) on delete cascade;
update public.gym_profiles set auth_user_id = user_id;
alter table public.gym_profiles alter column auth_user_id set default auth.uid();
alter table public.gym_profiles
  drop constraint gym_profiles_user_id_fkey,
  add constraint gym_profile_owner check (
    (shared_name is null and auth_user_id is not null and auth_user_id = user_id)
    or (shared_name is not null and auth_user_id is null)
  );
alter table public.gym_workout_sets
  drop constraint gym_workout_sets_user_id_fkey,
  add foreign key (user_id) references public.gym_profiles(user_id) on delete cascade;
alter table public.gym_food_entries
  drop constraint gym_food_entries_user_id_fkey,
  add foreign key (user_id) references public.gym_profiles(user_id) on delete cascade;

grant select on public.gym_profiles to anon;
grant update (revision, settings) on public.gym_profiles to anon;
grant select, insert, update, delete on public.gym_workout_sets, public.gym_food_entries to anon;
create policy gym_shared_profile_read on public.gym_profiles for select to anon, authenticated
  using (shared_name is not null);
create policy gym_shared_profile_write on public.gym_profiles for update to anon, authenticated
  using (shared_name is not null) with check (shared_name is not null);

create policy gym_shared_sets on public.gym_workout_sets for all to anon, authenticated
  using (exists (select 1 from public.gym_profiles p where p.user_id = gym_workout_sets.user_id and p.shared_name is not null))
  with check (exists (select 1 from public.gym_profiles p where p.user_id = gym_workout_sets.user_id and p.shared_name is not null));
create policy gym_shared_food on public.gym_food_entries for all to anon, authenticated
  using (exists (select 1 from public.gym_profiles p where p.user_id = gym_food_entries.user_id and p.shared_name is not null))
  with check (exists (select 1 from public.gym_profiles p where p.user_id = gym_food_entries.user_id and p.shared_name is not null));

create policy gym_shared_thumbnails on storage.objects for all to anon, authenticated
  using (
    bucket_id = 'gym-thumbnails' and storage.filename(name) in ('default','chest','back','legs')
    and exists (select 1 from public.gym_profiles p where p.shared_name is not null and storage.foldername(name) = array[p.user_id::text])
  )
  with check (
    bucket_id = 'gym-thumbnails' and storage.filename(name) in ('default','chest','back','legs')
    and exists (select 1 from public.gym_profiles p where p.shared_name is not null and storage.foldername(name) = array[p.user_id::text])
  );

create function public.gym_load_data(profile_id uuid)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with account as (select profile_id as id)
  select jsonb_build_object(
    'revision', coalesce(profile.revision, 0),
    'settings', profile.settings,
    'workouts', coalesce((
      select jsonb_agg(to_jsonb(w) - 'user_id' - 'created_at' order by w.created_at, w.id)
      from public.gym_workout_sets w where w.user_id = account.id
    ), '[]'::jsonb),
    'foods', coalesce((
      select jsonb_agg(to_jsonb(food_entry) - 'user_id' - 'created_at' order by food_entry.created_at, food_entry.id)
      from public.gym_food_entries food_entry where food_entry.user_id = account.id
    ), '[]'::jsonb)
  )
  from account left join public.gym_profiles profile on profile.user_id = account.id
$$;

create function public.gym_save_data(
  expected_revision bigint,
  new_settings jsonb,
  set_upserts jsonb,
  deleted_sets text[],
  food_upserts jsonb,
  deleted_foods text[],
  profile_id uuid
)
returns bigint
language plpgsql security invoker
set search_path = ''
as $$
declare
  account_id uuid := profile_id;
  next_revision bigint;
begin
  if account_id is null then
    raise insufficient_privilege using message = 'Profile required';
  end if;

  if expected_revision = 0 then
    insert into public.gym_profiles (user_id, revision, settings)
    values (account_id, 1, new_settings)
    on conflict (user_id) do nothing
    returning revision into next_revision;
  else
    update public.gym_profiles
    set revision = revision + 1, settings = new_settings
    where user_id = account_id and revision = expected_revision
    returning revision into next_revision;
  end if;

  if next_revision is null then
    raise sqlstate 'PT409' using message = 'Gym data changed on another device';
  end if;

  delete from public.gym_workout_sets where user_id = account_id and id = any(deleted_sets);
  insert into public.gym_workout_sets (user_id, id, date, "dayId", "dayName", "exerciseId", name, muscle, weight, reps)
  select account_id, w.id, w.date, w."dayId", w."dayName", w."exerciseId", w.name, w.muscle, w.weight, w.reps
  from jsonb_populate_recordset(null::public.gym_workout_sets, set_upserts) w
  on conflict (user_id, id) do update set
    date = excluded.date, "dayId" = excluded."dayId", "dayName" = excluded."dayName", "exerciseId" = excluded."exerciseId",
    name = excluded.name, muscle = excluded.muscle, weight = excluded.weight, reps = excluded.reps;

  delete from public.gym_food_entries where user_id = account_id and id = any(deleted_foods);
  insert into public.gym_food_entries (user_id, id, date, name, meal, amount, p, c, f, planned)
  select account_id, f.id, f.date, f.name, f.meal, f.amount, f.p, f.c, f.f, coalesce(f.planned, false)
  from jsonb_populate_recordset(null::public.gym_food_entries, food_upserts) f
  on conflict (user_id, id) do update set
    date = excluded.date, name = excluded.name, meal = excluded.meal, amount = excluded.amount,
    p = excluded.p, c = excluded.c, f = excluded.f, planned = excluded.planned;

  return next_revision;
end;
$$;

revoke execute on function public.gym_load_data(uuid) from public, anon, authenticated;
revoke execute on function public.gym_save_data(bigint, jsonb, jsonb, text[], jsonb, text[], uuid) from public, anon, authenticated;
grant execute on function public.gym_load_data(uuid) to anon, authenticated;
grant execute on function public.gym_save_data(bigint, jsonb, jsonb, text[], jsonb, text[], uuid) to anon, authenticated;

create or replace function public.gym_load_data()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select public.gym_load_data(auth.uid()) $$;

create or replace function public.gym_save_data(
  expected_revision bigint, new_settings jsonb, set_upserts jsonb, deleted_sets text[],
  food_upserts jsonb, deleted_foods text[]
)
returns bigint language sql security invoker set search_path = ''
as $$
  select public.gym_save_data(expected_revision, new_settings, set_upserts, deleted_sets, food_upserts, deleted_foods, auth.uid())
$$;

revoke insert, update on public.gym_profiles from authenticated;
grant insert (user_id, revision, settings), update (revision, settings) on public.gym_profiles to authenticated;

-- Reference foods carry USDA macros in grams per 100 g of edible food.
create table public.gym_food_catalog (
  id text primary key check (id ~ '^[0-9]{5}$'),
  name text not null check (length(btrim(name)) between 1 and 140),
  aliases text[] not null default '{}',
  source_description text not null,
  protein numeric not null check (protein between 0 and 100),
  carbs numeric not null check (carbs between 0 and 100),
  fat numeric not null check (fat between 0 and 100)
);
alter table public.gym_food_catalog enable row level security;
revoke all on public.gym_food_catalog from public, anon, authenticated;
grant select on public.gym_food_catalog to anon, authenticated;
create policy gym_food_catalog_read on public.gym_food_catalog for select to anon, authenticated using (true);

alter table public.gym_food_entries
  add column grams numeric check (grams between 0.1 and 3000),
  add column catalog_id text references public.gym_food_catalog(id),
  add constraint gym_food_catalog_portion check (catalog_id is null or grams is not null);
create index gym_food_catalog_reference on public.gym_food_entries (catalog_id) where catalog_id is not null;

-- Null meal names retain the old numeric category for existing logs.
alter table public.gym_food_entries
  add column meal_name text check (meal_name = '' or char_length(btrim(meal_name)) between 1 and 60);

create or replace function public.gym_save_data(
  expected_revision bigint,
  new_settings jsonb,
  set_upserts jsonb,
  deleted_sets text[],
  food_upserts jsonb,
  deleted_foods text[],
  profile_id uuid
)
returns bigint
language plpgsql security invoker
set search_path = ''
as $$
declare
  account_id uuid := profile_id;
  next_revision bigint;
begin
  if account_id is null then
    raise insufficient_privilege using message = 'Profile required';
  end if;

  if expected_revision = 0 then
    insert into public.gym_profiles (user_id, revision, settings)
    values (account_id, 1, new_settings)
    on conflict (user_id) do nothing
    returning revision into next_revision;
  else
    update public.gym_profiles
    set revision = revision + 1, settings = new_settings
    where user_id = account_id and revision = expected_revision
    returning revision into next_revision;
  end if;

  if next_revision is null then
    raise sqlstate 'PT409' using message = 'Gym data changed on another device';
  end if;

  delete from public.gym_workout_sets where user_id = account_id and id = any(deleted_sets);
  insert into public.gym_workout_sets (user_id, id, date, "dayId", "dayName", "exerciseId", name, muscle, weight, reps)
  select account_id, w.id, w.date, w."dayId", w."dayName", w."exerciseId", w.name, w.muscle, w.weight, w.reps
  from jsonb_populate_recordset(null::public.gym_workout_sets, set_upserts) w
  on conflict (user_id, id) do update set
    date = excluded.date, "dayId" = excluded."dayId", "dayName" = excluded."dayName", "exerciseId" = excluded."exerciseId",
    name = excluded.name, muscle = excluded.muscle, weight = excluded.weight, reps = excluded.reps;

  delete from public.gym_food_entries where user_id = account_id and id = any(deleted_foods);
  insert into public.gym_food_entries (user_id, id, date, name, meal, amount, p, c, f, planned, grams, catalog_id, meal_name)
  select account_id, f.id, f.date, f.name, f.meal, f.amount, f.p, f.c, f.f, coalesce(f.planned, false), f.grams, f.catalog_id, f.meal_name
  from jsonb_populate_recordset(null::public.gym_food_entries, food_upserts) f
  on conflict (user_id, id) do update set
    date = excluded.date, name = excluded.name, meal = excluded.meal, amount = excluded.amount,
    p = excluded.p, c = excluded.c, f = excluded.f, planned = excluded.planned, grams = excluded.grams, catalog_id = excluded.catalog_id,
    meal_name = coalesce(excluded.meal_name, gym_food_entries.meal_name);

  return next_revision;
end;
$$;

-- User explicitly approved profile creation by anyone using the shared, no-login app.
-- Visitors can supply only the display name; the database assigns the ID and empty data.
alter table public.gym_profiles
  drop constraint gym_profiles_shared_name_check,
  add constraint gym_profiles_shared_name_check check (
    shared_name = btrim(shared_name) and shared_name = normalize(shared_name)
    and char_length(shared_name) between 1 and 60
  ),
  add column created_at timestamptz not null default now(),
  alter column user_id set default gen_random_uuid(),
  alter column revision set default 1,
  alter column settings set default '{"goal":"Recomposition","targets":null,"days":[]}'::jsonb;

create unique index gym_shared_profile_name_ci
  on public.gym_profiles (lower(shared_name)) where shared_name is not null;

grant insert (shared_name) on public.gym_profiles to anon;
create policy gym_shared_profile_create on public.gym_profiles for insert to anon
  with check (
    shared_name is not null and auth_user_id is null and revision = 1
    and settings = '{"goal":"Recomposition","targets":null,"days":[]}'::jsonb
  );

-- Compare the sets for a scheduled exercise against its latest earlier session.
create index gym_workout_sets_user_exercise_recent
  on public.gym_workout_sets (user_id, "exerciseId", date desc, created_at desc);

create function public.gym_workout_volume_status(profile_id uuid, workout_date date)
returns table (exercise_id text, status text, missing_volume numeric)
language sql stable security invoker
set search_path = ''
as $$
  with selected_day as (
    select d.value
    from public.gym_profiles p
    cross join lateral jsonb_array_elements(p.settings->'days') with ordinality d(value, sequence)
    where p.user_id = profile_id
      and d.value->>'weekDay' = (extract(isodow from workout_date)::integer - 1)::text
    order by d.sequence
    limit 1
  )
  select e.value->>'id',
    case
      when current_work.volume is null then 'unlogged'
      when last_work.volume is null then 'first'
      when current_work.volume <= last_work.volume then 'insufficient'
      when current_work.volume < target.volume then 'partial'
      else 'sufficient'
    end,
    case when current_work.volume > last_work.volume and current_work.volume < target.volume
      then ceil((target.volume - current_work.volume)*100)/100 end
  from selected_day d
  cross join lateral jsonb_array_elements(d.value->'exercises') e(value)
  left join lateral (
    select sum(w.weight*w.reps) as volume
    from public.gym_workout_sets w
    where w.user_id = profile_id and w.date = workout_date
      and w."dayId" = d.value->>'id' and w."exerciseId" = e.value->>'id'
  ) current_work on true
  left join lateral (
    select w.date, w."dayId"
    from public.gym_workout_sets w
    where w.user_id = profile_id and w.date < workout_date and w."exerciseId" = e.value->>'id'
    order by w.date desc, w.created_at desc, w.id desc
    limit 1
  ) last_session on true
  left join lateral (
    select sum(w.weight*w.reps) as volume
    from public.gym_workout_sets w
    where w.user_id = profile_id and w.date = last_session.date
      and w."dayId" = last_session."dayId" and w."exerciseId" = e.value->>'id'
  ) last_work on true
  cross join lateral (select last_work.volume*1.05 as volume) target
$$;

revoke execute on function public.gym_workout_volume_status(uuid, date) from public, anon, authenticated;
grant execute on function public.gym_workout_volume_status(uuid, date) to anon, authenticated;

-- Skip empty weeks and use the latest logged matching weekday for each exercise.
create or replace function public.gym_workout_volume_status_weekly(profile_id uuid, workout_date date)
returns table (exercise_id text, status text, missing_volume numeric)
language sql stable security invoker
set search_path = ''
as $$
  with selected_day as (
    select d.value
    from public.gym_profiles p
    cross join lateral jsonb_array_elements(p.settings->'days') with ordinality d(value, sequence)
    where p.user_id = profile_id
      and d.value->>'weekDay' = (extract(isodow from workout_date)::integer - 1)::text
    order by d.sequence
    limit 1
  )
  select e.value->>'id',
    case
      when current_work.volume is null then 'unlogged'
      when last_work.volume is null then 'first'
      when current_work.volume <= last_work.volume then 'insufficient'
      when current_work.volume < target.volume then 'partial'
      else 'sufficient'
    end,
    case when current_work.volume > last_work.volume and current_work.volume < target.volume
      then ceil((target.volume - current_work.volume)*100)/100 end
  from selected_day d
  cross join lateral jsonb_array_elements(d.value->'exercises') e(value)
  left join lateral (
    select sum(w.weight*w.reps) as volume
    from public.gym_workout_sets w
    where w.user_id = profile_id and w.date = workout_date
      and w."dayId" = d.value->>'id' and w."exerciseId" = e.value->>'id'
  ) current_work on true
  left join lateral (
    select max(w.date) as date
    from public.gym_workout_sets w
    where w.user_id = profile_id and w.date < workout_date
      and (workout_date - w.date) % 7 = 0
      and w."dayId" = d.value->>'id' and w."exerciseId" = e.value->>'id'
  ) last_session on true
  left join lateral (
    select sum(w.weight*w.reps) as volume
    from public.gym_workout_sets w
    where w.user_id = profile_id and w.date = last_session.date
      and w."dayId" = d.value->>'id' and w."exerciseId" = e.value->>'id'
  ) last_work on true
  cross join lateral (select last_work.volume*1.05 as volume) target
$$;

revoke execute on function public.gym_workout_volume_status_weekly(uuid, date) from public, anon, authenticated;
grant execute on function public.gym_workout_volume_status_weekly(uuid, date) to anon, authenticated;

-- Sum each scheduled exercise's nearest matching-weekday baseline before applying 5%.
create or replace function public.gym_workout_daily_volume(profile_id uuid, workout_date date)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with selected_day as (
    select d.value
    from public.gym_profiles p
    cross join lateral jsonb_array_elements(p.settings->'days') with ordinality d(value, sequence)
    where p.user_id = profile_id
      and d.value->>'weekDay' = (extract(isodow from workout_date)::integer - 1)::text
    order by d.sequence
    limit 1
  ), exercise_baselines as (
    select d.value->>'id' as day_id, e.value->>'id' as exercise_id, last_work.volume
    from selected_day d
    cross join lateral jsonb_array_elements(d.value->'exercises') e(value)
    left join lateral (
      select max(w.date) as date
      from public.gym_workout_sets w
      where w.user_id = profile_id and w.date < workout_date
        and (workout_date - w.date) % 7 = 0
        and w."dayId" = d.value->>'id' and w."exerciseId" = e.value->>'id'
    ) last_session on true
    left join lateral (
      select sum(w.weight*w.reps) as volume
      from public.gym_workout_sets w
      where w.user_id = profile_id and w.date = last_session.date
        and w."dayId" = d.value->>'id' and w."exerciseId" = e.value->>'id'
    ) last_work on true
  ), baseline as (
    select count(*) as exercises, count(volume) as matched,
      coalesce(sum(volume),0) as volume
    from exercise_baselines
  ), current_work as (
    -- Keep the full daily total, but compare only exercises that have a baseline.
    select coalesce(sum(w.weight*w.reps),0) as total,
      coalesce(sum(w.weight*w.reps) filter (where b.volume is not null),0) as volume,
      count(b.volume) as sets
    from public.gym_workout_sets w
    left join exercise_baselines b on b.day_id = w."dayId" and b.exercise_id = w."exerciseId"
    where w.user_id = profile_id and w.date = workout_date
  )
  select jsonb_build_object(
    'volume',c.total,
    'compared_volume',c.volume,
    'baseline_volume',b.volume,
    'target_volume',b.volume*1.05,
    'missing_volume',greatest(ceil((b.volume*1.05-c.volume)*100)/100,0),
    'status',case
      when b.exercises=0 then 'no_schedule'
      when b.matched=0 then 'first'
      when c.sets=0 then 'unlogged'
      when c.volume<=b.volume then 'insufficient'
      when c.volume<b.volume*1.05 then 'partial'
      else 'sufficient'
    end
  )
  from baseline b cross join current_work c
$$;

revoke execute on function public.gym_workout_daily_volume(uuid,date) from public, anon, authenticated;
grant execute on function public.gym_workout_daily_volume(uuid,date) to anon, authenticated;
