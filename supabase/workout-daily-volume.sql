-- Sum each scheduled exercise's nearest matching-weekday baseline before applying 5%.
create function public.gym_workout_daily_volume(profile_id uuid, workout_date date)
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
    select last_work.volume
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
    select count(*) as exercises, count(*) filter (where volume is null) as missing,
      coalesce(sum(volume),0) as volume
    from exercise_baselines
  ), current_work as (
    select coalesce(sum(w.weight*w.reps),0) as volume, count(*) as sets
    from public.gym_workout_sets w
    where w.user_id = profile_id and w.date = workout_date
  )
  select jsonb_build_object(
    'volume',c.volume,
    'baseline_volume',b.volume,
    'target_volume',b.volume*1.05,
    'missing_volume',greatest(ceil((b.volume*1.05-c.volume)*100)/100,0),
    'status',case
      when b.exercises=0 then 'no_schedule'
      when b.missing>0 then 'first'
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
