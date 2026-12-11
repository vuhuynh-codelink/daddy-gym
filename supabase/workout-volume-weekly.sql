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
