/*
  te_0186 · "With colleague" (the user, 3 Dec 2026): an engineer rides with a colleague who pays the whole ride, and,
  being honest, wants the ride on record but claims ₹0. The ride's mode is 'with' and with_id names the colleague; the
  amount is always 0 (as Walk, no fare and no km rate). The app then looks for that colleague's ride the same day from
  and to the same places (within 1 km each end): found, it says so on both claims; not saved yet, it waits; saved but
  no such ride, the manager sees it. Everybody gets it (and Walk) from now.
*/
alter table public.te_rides add column if not exists with_id uuid references public.employees(id);
alter table public.te_rides drop constraint if exists te_rides_mode_check;
alter table public.te_rides add constraint te_rides_mode_check
  check (mode in ('bike', 'car', 'bus', 'train', 'metro', 'auto', 'taxi', 'taxi_bike', 'flight', 'walk', 'with'));

-- The day's save keeps with_id, and a 'with' ride is ₹0 whatever comes in.
do $$
declare f text;
  a1 text := $q$route_alts, route_why)$q$;
  a2 text := $q$case when jsonb_typeof(x->'route_alts') = 'object' then x->'route_alts' end, nullif(btrim(x->>'route_why'), ''))$q$;
  a3 text := $q$route_alts = excluded.route_alts, route_why = excluded.route_why;$q$;
  a4 text := $q$    if com then amt := 0; end if;$q$;
begin
  f := pg_get_functiondef('public.te_save_day(uuid, jsonb)'::regprocedure);
  if position(a1 in f) = 0 or position(a2 in f) = 0 or position(a3 in f) = 0 or position(a4 in f) = 0 then raise exception 'te_save_day changed'; end if;
  f := replace(f, a1, $q$route_alts, route_why, with_id)$q$);
  f := replace(f, a2, $q$case when jsonb_typeof(x->'route_alts') = 'object' then x->'route_alts' end, nullif(btrim(x->>'route_why'), ''), case when x->>'mode' = 'with' then nullif(x->>'with_id', '')::uuid end)$q$);
  f := replace(f, a3, $q$route_alts = excluded.route_alts, route_why = excluded.route_why, with_id = excluded.with_id;$q$);
  f := replace(f, a4, a4 || E'\n    if x->>''mode'' in (''with'', ''walk'') then amt := 0; end if;');
  execute f;
end $$;

/* For a claim: each 'with' ride and what the colleague's claim shows (matched / waiting / none), and each ride of this
   claim a colleague said they rode along on. Readable by whoever can read the claim. */
create or replace function public.te_with_check(p_claim uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare out jsonb;
begin
  if not exists (select 1 from te_claim(p_claim)) then return '{}'::jsonb; end if;  -- te_claim refuses who may not see it
  select jsonb_build_object(
    'mine', coalesce((select jsonb_object_agg(r.id, jsonb_build_object(
        'name', e.full_name, 'ecode', e.ecode,
        'state', case when m.id is not null then 'matched' when cd.id is null then 'waiting' else 'none' end,
        'mode', m.mode, 'amount', m.amount, 'number', mc.number))
      from te_days d join te_rides r on r.day_id = d.id and r.mode = 'with' and r.with_id is not null
      join employees e on e.id = r.with_id
      left join lateral (select d2.id from te_days d2 join te_claims c2 on c2.id = d2.claim_id where c2.employee_id = r.with_id and d2.day = d.day limit 1) cd on true
      left join lateral (select r2.*, d2.claim_id from te_days d2 join te_claims c2 on c2.id = d2.claim_id join te_rides r2 on r2.day_id = d2.id
          where c2.employee_id = r.with_id and d2.day = d.day and r2.mode <> 'with'
            and te_km(r2.from_lat, r2.from_lng, r.from_lat, r.from_lng) <= 1 and te_km(r2.to_lat, r2.to_lng, r.to_lat, r.to_lng) <= 1
          order by r2.seq limit 1) m on true
      left join te_claims mc on mc.id = m.claim_id
      where d.claim_id = p_claim), '{}'::jsonb),
    'riders', coalesce((select jsonb_object_agg(rid, names) from (
        select r.id as rid, jsonb_agg(jsonb_build_object('name', e.full_name, 'ecode', e.ecode)) as names
        from te_days d join te_claims c on c.id = d.claim_id join te_rides r on r.day_id = d.id
        join te_days d2 on d2.day = d.day join te_rides r2 on r2.day_id = d2.id and r2.mode = 'with' and r2.with_id = c.employee_id
        join te_claims c2 on c2.id = d2.claim_id join employees e on e.id = c2.employee_id
        where d.claim_id = p_claim and r.mode <> 'with'
          and te_km(r2.from_lat, r2.from_lng, r.from_lat, r.from_lng) <= 1 and te_km(r2.to_lat, r2.to_lng, r.to_lat, r.to_lng) <= 1
        group by r.id) x), '{}'::jsonb)
  ) into out;
  return out;
end $f$;
revoke all on function public.te_with_check(uuid) from public, anon;
grant execute on function public.te_with_check(uuid) to authenticated;

-- Colleagues to pick: every active employee who has Travel (name, E-code).
create or replace function public.te_with_people() returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select case when current_employee_id() is null then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'ecode', e.ecode) order by e.full_name)
    from employees e where e.is_active and e.id <> current_employee_id()
      and exists (select 1 from te_claims c where c.employee_id = e.id)), '[]'::jsonb) end;
$f$;
revoke all on function public.te_with_people() from public, anon;
grant execute on function public.te_with_people() to authenticated;
