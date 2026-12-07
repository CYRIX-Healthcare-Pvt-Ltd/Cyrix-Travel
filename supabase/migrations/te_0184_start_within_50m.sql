/*
  te_0184 — Start my day (and Restart) need the phone's location within 50 m (the user, 3 Dec: "make it max 50"); was 500 m. SW Admin → Settings → Home: "Start my day within, m" (start_accuracy_m).
*/
insert into public.te_policy (key, value) values ('start_accuracy_m', '50') on conflict (key) do nothing;

CREATE OR REPLACE FUNCTION public.te_restart_day(p_lat double precision, p_lng double precision, p_accuracy real, p_place text, p_reason text)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := current_employee_id(); the_day date := (now() at time zone 'Asia/Kolkata')::date; e te_day_ends;
begin
  if not travel_has_access() then raise exception 'Travel Expense has not been given to you yet'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'Write why you are going out again'; end if;
  if not travel_point_ok(p_lat, p_lng) then raise exception 'Your location could not be read — allow location and try again'; end if;
  if p_accuracy is null or p_accuracy > coalesce((te_pol('start_accuracy_m'))::text::numeric, 50) then
    raise exception 'Your location is not exact enough (± % m). Press Try again', coalesce(round(p_accuracy)::text, '?');
  end if;
  select * into e from te_day_ends where employee_id = me and day = the_day;
  if e.id is null then raise exception 'Today is not ended'; end if;
  insert into te_day_restarts (employee_id, day, lat, lng, accuracy, place, reason, ended_at, ended_lat, ended_lng, ended_place)
  values (me, the_day, p_lat, p_lng, p_accuracy, nullif(btrim(coalesce(p_place, '')), ''), btrim(p_reason), e.at, e.lat, e.lng, e.place);
  delete from te_day_ends where id = e.id;
  return the_day;
end $function$
;

CREATE OR REPLACE FUNCTION public.te_start_day(p_lat double precision, p_lng double precision, p_accuracy real DEFAULT NULL::real, p_place text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  me uuid := current_employee_id();
  today date := (now() at time zone 'Asia/Kolkata')::date;
  first_shot timestamptz;
begin
  if not travel_has_access() then raise exception 'Travel Expense has not been given to you yet'; end if;
  if not travel_point_ok(p_lat, p_lng) then raise exception 'Your location could not be read — allow location and try again'; end if;
  if p_accuracy is null or p_accuracy > coalesce((te_pol('start_accuracy_m'))::text::numeric, 50) then
    raise exception 'Your location is not exact enough (± % m). Press Try again', coalesce(round(p_accuracy)::text, '?');
  end if;
  if exists (select 1 from te_day_starts where employee_id = me and day = today) then
    raise exception 'Your day is already started';
  end if;
  -- The last day worked, still open: ended first (te_0150).
  if te_open_day(me) is not null then
    raise exception 'End % first', to_char(te_open_day(me), 'FMDD Mon');
  end if;
  -- Before the day's first visit photo only: a start pressed in the evening says nothing of the morning.
  select min(shot_at) into first_shot from te_visit_photos where employee_id = me and day = today;
  if first_shot is not null then
    raise exception 'Your first visit photo today was at % — a day starts before it',
      to_char(first_shot at time zone 'Asia/Kolkata', 'FMHH12:MI am');
  end if;
  insert into te_day_starts (employee_id, day, lat, lng, accuracy, place)
  values (me, today, p_lat, p_lng, p_accuracy, nullif(btrim(coalesce(p_place, '')), ''));
end $function$
;

