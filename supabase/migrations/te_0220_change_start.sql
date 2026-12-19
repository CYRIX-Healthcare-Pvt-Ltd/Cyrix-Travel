/*
  te_0220 — Change start (the user, 19 Dec: "when i reached vytilla only i remembered and clicked start my day, so i
  need option to remap it"; "we should have option home, last day end my day location and mark on map"). Pressing ride
  1's locked From moves the day's start to Home, where the last claimed day ended, or a place marked on the map. It
  counts in the same 3 a month as home changes ("this is included in that 3 in a month"); the old place is kept and the
  approver sees it. Test logins first. Watch does not time from a changed start (fixed_note, te_0113).
*/
alter table public.te_day_starts add column if not exists was_lat double precision;
alter table public.te_day_starts add column if not exists was_lng double precision;
alter table public.te_day_starts add column if not exists was_place text;
alter table public.te_day_starts add column if not exists moved_how text;
alter table public.te_day_starts add column if not exists moved_at timestamptz;

-- Home changes and start changes, one count a month.
create or replace function public.te_home_changes()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'limit', coalesce((te_pol('home_changes_month') #>> '{}')::int, 3),
    'used', (select count(*) from te_home_moves m
             where m.employee_id = current_employee_id() and m.from_lat is not null
               and (m.at at time zone 'Asia/Kolkata') >= date_trunc('month', now() at time zone 'Asia/Kolkata'))
          + (select count(*) from te_day_starts s
             where s.employee_id = current_employee_id() and s.moved_at is not null
               and (s.moved_at at time zone 'Asia/Kolkata') >= date_trunc('month', now() at time zone 'Asia/Kolkata')))
$$;

create or replace function public.te_change_start(p_day date, p_how text, p_lat double precision, p_lng double precision, p_place text default null)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := current_employee_id(); s te_day_starts; ch jsonb;
begin
  if not travel_has_access() then raise exception 'Travel Expense has not been given to you yet'; end if;
  if not exists (select 1 from employees where id = me and upper(ecode) in ('E6666', 'E7777', 'E8888', 'E9999')) then
    raise exception 'Changing the start is not open yet';
  end if;
  if coalesce(p_how, '') not in ('home', 'last', 'map') then raise exception 'Choose Home, where you last ended, or the map'; end if;
  if not travel_point_ok(p_lat, p_lng) then raise exception 'Choose the place on the map'; end if;
  select * into s from te_day_starts where employee_id = me and day = p_day;
  if s.id is null then raise exception 'That day has no Start my day'; end if;
  if exists (select 1 from te_days d join te_claims c on c.id = d.claim_id
              where c.employee_id = me and d.day = p_day and c.status not in ('draft', 'returned', 'recalled')) then
    raise exception 'That day''s claim is already sent';
  end if;
  ch := te_home_changes();
  if (ch ->> 'used')::int >= (ch ->> 'limit')::int then
    raise exception 'Only % changes a month (home and start together) — this month''s are used', ch ->> 'limit';
  end if;
  update te_day_starts set
    was_lat = coalesce(was_lat, lat), was_lng = coalesce(was_lng, lng), was_place = coalesce(was_place, place, round(lat::numeric, 4) || ', ' || round(lng::numeric, 4)),
    lat = p_lat, lng = p_lng, place = nullif(btrim(coalesce(p_place, '')), ''),
    moved_how = p_how, moved_at = now(),
    fixed_note = 'Start changed by the engineer', fixed_at = now()
  where id = s.id;
end $$;
revoke all on function public.te_change_start(date, text, double precision, double precision, text) from public, anon;
grant execute on function public.te_change_start(date, text, double precision, double precision, text) to authenticated;

-- The claim's starts carry the old place and how it was changed, for the approver.
do $$
declare f text;
  was text := $q$'home_limit', te_home_limit_m()) order by s.day)$q$;
begin
  f := pg_get_functiondef('public.te_claim_starts(uuid)'::regprocedure);
  if position(was in f) = 0 then raise exception 'te_claim_starts changed'; end if;
  execute replace(f, was, $q$'home_limit', te_home_limit_m(), 'was_place', s.was_place, 'moved_how', s.moved_how, 'moved_at', s.moved_at) order by s.day)$q$);
end $$;
