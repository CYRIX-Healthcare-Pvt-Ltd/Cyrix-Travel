/*
  te_0201 · Special duty DA only near the duty's place (the user, 8 Dec: "if it is near sabarimala only they will get
  DA 1000"; "10 km"; "if any ride comes inside 10km of sabarimala give 1000"; "if inbetween these guys visits sabarimala
  they should get"). A day inside an approved duty takes the duty's DA only when, that day, a ride starts or ends, a
  visit photo is taken, or the day starts or ends within duty_near_km of the duty's place; any other day takes the usual
  DA. A duty with no place on the map (before te_0189) keeps every day, as before.
*/
insert into public.te_policy (key, value) values ('duty_near_km', '10'::jsonb) on conflict (key) do nothing;

create or replace function public.te_duty_near(p_employee uuid, p_day date, p_rides jsonb)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  du te_duties := te_duty_on(p_employee, p_day);
  km float8 := coalesce((select (value #>> '{}')::float8 from te_policy where key = 'duty_near_km'), 10);
begin
  if du.id is null then return false; end if;
  if du.place_lat is null or du.place_lng is null then return true; end if;
  return exists (
      select 1 from jsonb_array_elements(coalesce(p_rides, '[]')) v
       where (nullif(v->>'from_lat', '') is not null and te_km(du.place_lat, du.place_lng, (v->>'from_lat')::float8, (v->>'from_lng')::float8) <= km)
          or (nullif(v->>'to_lat', '') is not null and te_km(du.place_lat, du.place_lng, (v->>'to_lat')::float8, (v->>'to_lng')::float8) <= km))
    or exists (select 1 from te_day_starts s where s.employee_id = p_employee and s.day = p_day and te_km(du.place_lat, du.place_lng, s.lat, s.lng) <= km)
    or exists (select 1 from te_day_ends e where e.employee_id = p_employee and e.day = p_day and te_km(du.place_lat, du.place_lng, e.lat, e.lng) <= km)
    or exists (select 1 from te_visit_photos p where p.employee_id = p_employee and p.day = p_day and p.lat is not null and te_km(du.place_lat, du.place_lng, p.lat, p.lng) <= km);
end $$;
revoke execute on function public.te_duty_near(uuid, date, jsonb) from public, anon;
grant execute on function public.te_duty_near(uuid, date, jsonb) to authenticated;

-- The day's save: 'duty' also needs the day near the duty's place.
do $$
declare f text;
  was text := $q$  if p_day->>'da_kind' = 'duty' and (te_duty_on(c.employee_id, (p_day->>'day')::date)).id is null then
    raise exception '% is not in an approved special duty — choose another DA', to_char((p_day->>'day')::date, 'FMDD Mon');
  end if;
$q$;
begin
  f := replace(pg_get_functiondef('public.te_save_day(uuid, jsonb)'::regprocedure), chr(13), '');
  if position(was in f) = 0 then raise exception 'te_save_day changed'; end if;
  execute replace(f, was, was || $q$  if p_day->>'da_kind' = 'duty' and not te_duty_near(c.employee_id, (p_day->>'day')::date, p_day->'rides') then
    raise exception '% — no ride, photo, start or end within % km of %: choose another DA', to_char((p_day->>'day')::date, 'FMDD Mon'),
      coalesce((select value #>> '{}' from te_policy where key = 'duty_near_km'), '10'), (te_duty_on(c.employee_id, (p_day->>'day')::date)).name;
  end if;
$q$);
end $$;

-- The claim's duties carry their place and the distance, so the day editor decides the same way.
do $$
declare f text;
  was text := $q$'da', x.da,
        'letter_path'$q$;
begin
  f := replace(pg_get_functiondef('public.te_claim(uuid)'::regprocedure), chr(13), '');
  if position(was in f) = 0 then raise exception 'te_claim changed'; end if;
  execute replace(f, was, $q$'da', x.da, 'place_lat', x.place_lat, 'place_lng', x.place_lng,
        'near_km', coalesce((select (value #>> '{}')::float8 from te_policy where key = 'duty_near_km'), 10),
        'letter_path'$q$);
end $$;
