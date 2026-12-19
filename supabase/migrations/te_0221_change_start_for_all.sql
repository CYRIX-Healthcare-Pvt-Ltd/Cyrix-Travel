/*
  te_0221 — Change start for everybody (the user, 19 Dec: "push to all"), and counted with Photo not possible, not
  home changes (the user, 19 Dec: "It should be of visit photo isn't"): the month's Photo not possible limit
  (te_skip_limit) covers both. A start changed again on the same day is not counted twice. te_0220 is changed back
  for home changes.
*/
create or replace function public.te_home_changes()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'limit', coalesce((te_pol('home_changes_month') #>> '{}')::int, 3),
    'used', (select count(*) from te_home_moves m
             where m.employee_id = current_employee_id() and m.from_lat is not null
               and (m.at at time zone 'Asia/Kolkata') >= date_trunc('month', now() at time zone 'Asia/Kolkata')))
$$;

-- Photo not possible and changed starts in a month, one count.
create or replace function public.te_skips_used(p_employee uuid, p_month date)
returns int language sql stable security definer set search_path = public as $$
  select ((select count(*) from te_rides r join te_days d on d.id = r.day_id join te_claims k on k.id = d.claim_id
            where k.employee_id = p_employee and k.month = p_month and coalesce(btrim(r.photo_skip), '') <> '')
        + (select count(*) from te_days d join te_claims k on k.id = d.claim_id
            where k.employee_id = p_employee and k.month = p_month and coalesce(btrim(d.start_skip), '') <> '')
        + (select count(*) from te_day_starts s
            where s.employee_id = p_employee and s.moved_at is not null and s.day >= p_month and s.day < (p_month + interval '1 month')::date))::int
$$;
revoke all on function public.te_skips_used(uuid, date) from public, anon, authenticated;

create or replace function public.te_change_start(p_day date, p_how text, p_lat double precision, p_lng double precision, p_place text default null)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := current_employee_id(); s te_day_starts; mon date := date_trunc('month', p_day)::date; lim int;
begin
  if not travel_has_access() then raise exception 'Travel Expense has not been given to you yet'; end if;
  if coalesce(p_how, '') not in ('home', 'last', 'map') then raise exception 'Choose Home, where you last ended, or the map'; end if;
  if not travel_point_ok(p_lat, p_lng) then raise exception 'Choose the place on the map'; end if;
  select * into s from te_day_starts where employee_id = me and day = p_day;
  if s.id is null then raise exception 'That day has no Start my day'; end if;
  if exists (select 1 from te_days d join te_claims c on c.id = d.claim_id
              where c.employee_id = me and d.day = p_day and c.status not in ('draft', 'returned', 'recalled')) then
    raise exception 'That day''s claim is already sent';
  end if;
  lim := te_skip_limit(me, mon);
  if s.moved_at is null and te_skips_used(me, mon) >= lim then
    raise exception 'Photo not possible and start changes are used up for % (% a month)', to_char(mon, 'FMMonth'), lim;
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

-- Sending a claim counts the month's changed starts with its Photo not possible.
do $$
declare f text;
  was text := $q$      lim := te_skip_limit(c.employee_id, c.month);$q$;
begin
  f := pg_get_functiondef('public.te_submit(uuid)'::regprocedure);
  if position(was in f) = 0 then raise exception 'te_submit changed'; end if;
  execute replace(f, was, $q$      used := used + (select count(*) from te_day_starts s where s.employee_id = c.employee_id and s.moved_at is not null
                        and s.day >= c.month and s.day < (c.month + interval '1 month')::date);
$q$ || was);
end $$;
