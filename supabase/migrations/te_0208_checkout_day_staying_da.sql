-- te_0208 (10 Dec): the check-out day takes the staying DA too (the user, 10 Dec: "check out also need that DA"), so a
-- stay checked in on 8 Dec and out on 10 Dec gets ₹300 out of district (₹400 out of state) on 8, 9 and 10 Dec.
-- A day with no night of its own, after a night (this person's room on any claim, or a colleague's room they shared), whose
-- map gave out of district, goes to the staying DA: out of state when the night before was, else out of district. A
-- staying DA the map gave on a day with no night and no night before it goes back to out of district. Test logins first,
-- as the room stay of more nights is (te_0207).
create or replace function public.te_stay_checkout(p_claim uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c te_claims;
begin
  select * into c from te_claims where id = p_claim;
  if c.id is null or not exists (select 1 from employees e where e.id = c.employee_id and e.ecode in ('E6666', 'E7777', 'E8888', 'E9999')) then
    return;
  end if;
  update te_days d set da_kind = k.nk, da_auto = k.nk, da_amount = te_da(c.grade, k.nk, d.purpose, c.designation)
    from (select x.id, case when exists (select 1 from te_days p join te_claims pk on pk.id = p.claim_id
                                          where pk.employee_id = c.employee_id and p.day = x.day - 1 and p.da_kind = 'out_state_stay')
                            then 'out_state_stay' else 'out_state' end nk
            from te_days x
           where x.claim_id = p_claim and x.da_kind = 'out_district' and x.da_auto = 'out_district'
             and not te_night_on(c.employee_id, x.day) and te_night_on(c.employee_id, x.day - 1)) k
   where d.id = k.id;
  update te_days d set da_kind = 'out_district', da_auto = 'out_district', da_amount = te_da(c.grade, 'out_district', d.purpose, c.designation)
   where d.claim_id = p_claim and d.da_kind in ('out_state', 'out_state_stay') and d.da_auto = d.da_kind
     and not te_night_on(c.employee_id, d.day) and not te_night_on(c.employee_id, d.day - 1);
end $$;

-- A night on that date: a room on one of the person's own days, or a colleague's room they shared.
create or replace function public.te_night_on(p_emp uuid, p_day date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from te_hotels h join te_days d on d.id = h.day_id join te_claims k on k.id = d.claim_id
                  where d.day = p_day and (k.employee_id = p_emp or h.shared_with = p_emp))
$$;
revoke all on function public.te_night_on(uuid, date) from public, anon, authenticated;
revoke all on function public.te_stay_checkout(uuid) from public, anon, authenticated;

-- te_save_day
CREATE OR REPLACE FUNCTION public.te_save_day(p_claim uuid, p_day jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c te_claims; r te_grade_rules; did uuid := (p_day->>'id')::uuid; x jsonb; amt numeric; n int := 0;
  other text;
  hm travel_homes; wk travel_works; com boolean;
  aurum boolean; far int; out_km numeric; bad text;
  ex te_hotels; ex2 te_hotels; hid uuid; old_key uuid; anchor uuid; rid uuid; st_in date; st_out date; st_total numeric; nights int; share numeric;
  nt date; nd uuid; nk text; kind1 text; i int; keep uuid[] := '{}'; ids uuid[];
begin
  select * into c from te_claims where id = p_claim;
  if not te_can_edit(p_claim) then raise exception 'This claim cannot be changed now'; end if;
  if (p_day->>'day')::date < c.month or (p_day->>'day')::date >= (c.month + interval '1 month') then
    raise exception 'That date is not in this month''s claim';
  end if;
  -- A day is added within claim_within_days of it, today counted (te_0093); a day saved in time keeps its date.
  if te_claim_from() is not null and (p_day->>'day')::date < te_claim_from()
     and not exists (select 1 from te_days where id = did and day = (p_day->>'day')::date) then
    raise exception 'Only days from % can be added', to_char(te_claim_from(), 'Dy FMDD Mon');
  end if;
  r := te_rule(c.grade);
  select * into hm from travel_homes where employee_id = c.employee_id;
  select * into wk from travel_works where employee_id = c.employee_id;
  if p_day->>'da_kind' = 'aurum_per_diem' and coalesce((p_day->'hotel'->>'amount')::numeric, 0) > 0 then
    raise exception 'Per diem is paid only without a room stay. Choose Actual food, or remove the room';
  end if;
  aurum := coalesce(c.grade ~ '^E[1-6]$', false);
  /* Aurum (te_0168; te_0204, the user, 9 Dec: "the 100 km is radius"): a day that starts from home and whose farthest
     place is less than 100 km from home in a straight line is local travel: no per diem, no food at actual. */
  if aurum and coalesce(p_day->>'da_kind', 'none') like 'aurum%' and hm.employee_id is not null
     and jsonb_array_length(coalesce(p_day->'rides', '[]')) > 0
     and nullif(p_day->'rides'->0->>'from_lat', '') is not null
     and te_km(hm.lat, hm.lng, (p_day->'rides'->0->>'from_lat')::float8, (p_day->'rides'->0->>'from_lng')::float8) <= 0.5 then
    select coalesce(max(te_km(hm.lat, hm.lng, (rr->>'to_lat')::float8, (rr->>'to_lng')::float8)), 0)::numeric into out_km
      from jsonb_array_elements(p_day->'rides') rr where nullif(rr->>'to_lat', '') is not null;
    if out_km < 100 then
      raise exception 'Farthest place only % km from home, inside the 100 km radius: local travel, no per diem or food. Choose None', round(out_km);
    end if;
  end if;
  -- Aurum service calls carry the asset / MPT number and the service report number (te_0168).
  if aurum then
    select string_agg(coalesce(nullif(trim(v->>'ticket_no'), ''), 'a service call'), ', ') into bad
      from jsonb_array_elements(coalesce(p_day->'tickets', '[]')) v
     where coalesce(trim(v->>'asset_no'), '') = '' or coalesce(trim(v->>'service_report'), '') = '';
    if bad is not null then raise exception 'Enter the asset / MPT number and the service report number for %', bad; end if;
  end if;
  if p_day->>'da_kind' = 'duty' and (te_duty_on(c.employee_id, (p_day->>'day')::date)).id is null then
    raise exception '% is not in an approved special duty — choose another DA', to_char((p_day->>'day')::date, 'FMDD Mon');
  end if;
  if p_day->>'da_kind' = 'duty' and not te_duty_near(c.employee_id, (p_day->>'day')::date, p_day->'rides') then
    raise exception '% — no ride, photo, start or end within % km of %: choose another DA', to_char((p_day->>'day')::date, 'FMDD Mon'),
      coalesce((select value #>> '{}' from te_policy where key = 'duty_near_km'), '10'), (te_duty_on(c.employee_id, (p_day->>'day')::date)).name;
  end if;
  if p_day->>'da_kind' = 'deputation' and te_dep_on(c.employee_id, (p_day->>'day')::date) is null then
    raise exception '% is not in an approved deputation — choose another DA', to_char((p_day->>'day')::date, 'FMDD Mon');
  end if;
  -- One claim a day, so one DA a day (the user, 23 Oct): a date already in another of this person's claims is refused.
  select coalesce(k.number, 'your ' || to_char(k.month, 'FMMon') || ' draft') into other
    from te_days d join te_claims k on k.id = d.claim_id
   where k.employee_id = c.employee_id and k.id <> p_claim and d.day = (p_day->>'day')::date limit 1;
  if other is not null then
    raise exception '% is already claimed in % — one claim a day', to_char((p_day->>'day')::date, 'FMDD Mon'), other;
  end if;
  other := null;
  insert into te_days (id, claim_id, day, place, district, purpose, da_kind, da_amount, continues_day, remarks, place_lat, place_lng, da_auto, dep_off, start_skip)
  values (did, p_claim, (p_day->>'day')::date, p_day->>'place', p_day->>'district', p_day->>'purpose',
    coalesce(p_day->>'da_kind', 'none'), case when p_day->>'da_kind' = 'duty' then case when exists (select 1 from te_purposes where label = p_day->>'purpose' and not gives_da) then 0
      else (te_duty_on(c.employee_id, (p_day->>'day')::date)).da end
    else te_da(c.grade, coalesce(p_day->>'da_kind', 'none'), p_day->>'purpose', c.designation) end,
    nullif(p_day->>'continues_day', '')::date, p_day->>'remarks',
    nullif(p_day->>'place_lat', '')::float8, nullif(p_day->>'place_lng', '')::float8, nullif(p_day->>'da_auto', ''), nullif(p_day->>'dep_off', ''), nullif(btrim(p_day->>'start_skip'), ''))
  on conflict (id) do update set day = excluded.day, place = excluded.place, district = excluded.district,
    purpose = excluded.purpose, da_kind = excluded.da_kind, da_amount = excluded.da_amount,
    continues_day = excluded.continues_day, remarks = excluded.remarks,
    place_lat = excluded.place_lat, place_lng = excluded.place_lng, da_auto = excluded.da_auto, dep_off = excluded.dep_off, start_skip = excluded.start_skip, stay_made = null;

  delete from te_rides where day_id = did and id not in (select (v->>'id')::uuid from jsonb_array_elements(coalesce(p_day->'rides', '[]')) v);
  for x in select * from jsonb_array_elements(coalesce(p_day->'rides', '[]')) loop
    n := n + 1;
    amt := case x->>'mode'
      when 'bike' then coalesce((x->>'claimed_km')::numeric, 0) * coalesce(r.bike_rate, 5)
      when 'car'  then coalesce((x->>'claimed_km')::numeric, 0) * coalesce(r.car_rate, 11)
      else coalesce((x->>'fare')::numeric, 0) end;
    -- Home to work or work to home is the daily commute: nothing claimed, whatever the mode (te_0085).
    com := hm.employee_id is not null and wk.employee_id is not null
      and nullif(x->>'from_lat', '') is not null and nullif(x->>'to_lat', '') is not null
      and ((te_km(hm.lat, hm.lng, (x->>'from_lat')::float8, (x->>'from_lng')::float8) <= 0.3 and te_km(wk.lat, wk.lng, (x->>'to_lat')::float8, (x->>'to_lng')::float8) <= 0.3)
        or (te_km(wk.lat, wk.lng, (x->>'from_lat')::float8, (x->>'from_lng')::float8) <= 0.3 and te_km(hm.lat, hm.lng, (x->>'to_lat')::float8, (x->>'to_lng')::float8) <= 0.3));
    if com then amt := 0; end if;
    if x->>'mode' in ('with', 'walk') then amt := 0; end if;
    insert into te_rides (id, day_id, seq, from_name, from_lat, from_lng, to_name, to_lat, to_lng, mode, claimed_km, map_km, fare, amount, note, inter, same_ticket, ticket_date, return_leg, purpose, project, photo_skip, commute, route_km, route_alts, route_why, with_id)
    values ((x->>'id')::uuid, did, n, x->>'from_name', (x->>'from_lat')::float8, (x->>'from_lng')::float8,
      x->>'to_name', (x->>'to_lat')::float8, (x->>'to_lng')::float8, x->>'mode',
      nullif(x->>'claimed_km', '')::numeric, nullif(x->>'map_km', '')::numeric, nullif(x->>'fare', '')::numeric, round(amt, 2), x->>'note', nullif(x->>'inter', '')::boolean, case when jsonb_typeof(x->'same_ticket') = 'object' then x->'same_ticket' end, nullif(x->>'ticket_date', '')::date, case when jsonb_typeof(x->'return_leg') = 'object' then x->'return_leg' end,
      nullif(btrim(x->>'purpose'), ''), nullif(btrim(x->>'project'), ''), nullif(btrim(x->>'photo_skip'), ''), coalesce(com, false), nullif(x->>'route_km', '')::numeric, case when jsonb_typeof(x->'route_alts') = 'object' then x->'route_alts' end, nullif(btrim(x->>'route_why'), ''), case when x->>'mode' = 'with' then nullif(x->>'with_id', '')::uuid end)
    on conflict (id) do update set seq = excluded.seq, from_name = excluded.from_name, from_lat = excluded.from_lat,
      from_lng = excluded.from_lng, to_name = excluded.to_name, to_lat = excluded.to_lat, to_lng = excluded.to_lng,
      mode = excluded.mode, claimed_km = excluded.claimed_km, map_km = excluded.map_km, fare = excluded.fare,
      amount = excluded.amount, note = excluded.note, inter = excluded.inter, same_ticket = excluded.same_ticket, ticket_date = excluded.ticket_date, return_leg = excluded.return_leg,
      purpose = excluded.purpose, project = excluded.project, photo_skip = excluded.photo_skip, commute = excluded.commute, route_km = excluded.route_km, route_alts = excluded.route_alts, route_why = excluded.route_why, with_id = excluded.with_id;
  end loop;

  delete from te_tickets where day_id = did and id not in (select (v->>'id')::uuid from jsonb_array_elements(coalesce(p_day->'tickets', '[]')) v);
  insert into te_tickets (id, day_id, ticket_no, service_report, place, asset_no, ride_id)
  select (v->>'id')::uuid, did, trim(v->>'ticket_no'), nullif(trim(v->>'service_report'), ''), nullif(trim(v->>'place'), ''), nullif(trim(v->>'asset_no'), ''), nullif(v->>'ride_id', '')::uuid
  from jsonb_array_elements(coalesce(p_day->'tickets', '[]')) v where coalesce(trim(v->>'ticket_no'), '') <> ''
  on conflict (id) do update set ticket_no = excluded.ticket_no, service_report = excluded.service_report, place = excluded.place, asset_no = excluded.asset_no, ride_id = excluded.ride_id;

  -- One hotel night. A room a colleague already claimed with this person cannot be claimed again (policy: no split claims).
  -- A night the company paid claims ₹0 and is kept (te_0043).
  -- Or a stay of more nights on one bill (te_0207), entered on any day from its check-in to its check-out: each night on
  -- its own day of this claim with its share, the first night's id as stay_id on every night, the bills on the first night.
  select * into ex from te_hotels where day_id = did;
  hid := nullif(p_day->'hotel'->>'id', '')::uuid;
  old_key := coalesce(nullif(p_day->'hotel'->>'stay_id', '')::uuid, ex.stay_id);
  if p_day->'hotel' is not null and jsonb_typeof(p_day->'hotel') = 'object' and (coalesce(nullif(p_day->'hotel'->>'stay_total', '')::numeric, (p_day->'hotel'->>'amount')::numeric, 0) > 0
     or exists (select 1 from te_hotels hh where hh.id in (hid, old_key) and hh.company_booking is not null)
     or exists (select 1 from te_bills bb where bb.owner_id in (hid, old_key) and te_bill_company(bb) is not null)) then
    st_in := coalesce(nullif(p_day->'hotel'->>'stay_in', '')::date, (p_day->>'day')::date);
    st_out := coalesce(nullif(p_day->'hotel'->>'stay_out', '')::date, st_in + 1);
    nights := st_out - st_in;
    if nights < 1 or (p_day->>'day')::date < st_in or (p_day->>'day')::date > st_out then
      raise exception 'The room stay must take in %: check in on or before it, check out on or after it', to_char((p_day->>'day')::date, 'FMDD Mon');
    end if;
    if st_in < c.month or st_out - 1 >= (c.month + interval '1 month')::date then
      raise exception 'The stay''s nights must be in %', to_char(c.month, 'FMMonth');
    end if;
    st_total := coalesce(nullif(p_day->'hotel'->>'stay_total', '')::numeric, (p_day->'hotel'->>'amount')::numeric);
    share := round(st_total / nights, 2);
    for i in 0 .. nights - 1 loop
      nt := st_in + i;
      select e.full_name || ' (' || e.ecode || ')' into other
      from te_hotels h join te_days d on d.id = h.day_id join te_claims k on k.id = d.claim_id join employees e on e.id = k.employee_id
      where h.shared_with = c.employee_id and d.day = nt and k.id <> p_claim limit 1;
      if other is not null and nights = 1 and nt = (p_day->>'day')::date then raise exception 'This room is already claimed by % for that night', other; end if;
      if other is not null then raise exception 'This room is already claimed by % for the night of %', other, to_char(nt, 'FMDD Mon'); end if;
    end loop;
    -- A night's day made for the stay takes the staying DA of the day it was entered on, out of district or out of state.
    kind1 := case when coalesce(p_day->>'da_kind', 'none') in ('out_state', 'out_state_stay') then p_day->>'da_kind'
                  when p_day->>'da_kind' = 'out_district' then
                    case when hm.state is not null and exists (select 1 from te_days d, unnest(string_to_array(coalesce(d.states, ''), ',')) s
                                where d.id = did and btrim(s) <> '' and lower(btrim(s)) <> lower(hm.state)) then 'out_state_stay' else 'out_state' end
                  else 'none' end;
    ids := array_remove(array[hid, ex.id, old_key], null) || coalesce((select array_agg(h.id) from te_hotels h where h.stay_id = old_key), '{}');
    for i in 0 .. nights - 1 loop
      nt := st_in + i;
      nd := null;
      if nt = (p_day->>'day')::date then nd := did;
      else
        select id into nd from te_days where claim_id = p_claim and day = nt;
        if nd is null then
          if nt > current_date then raise exception 'The night of % is after today: claim the stay once you check out', to_char(nt, 'FMDD Mon'); end if;
          if te_claim_from() is not null and nt < te_claim_from() then
            raise exception 'Only days from % can be added', to_char(te_claim_from(), 'Dy FMDD Mon');
          end if;
          select coalesce(k.number, 'your ' || to_char(k.month, 'FMMon') || ' draft') into other
            from te_days d join te_claims k on k.id = d.claim_id
           where k.employee_id = c.employee_id and k.id <> p_claim and d.day = nt limit 1;
          if other is not null then raise exception '% is already claimed in % — one claim a day', to_char(nt, 'FMDD Mon'), other; end if;
          insert into te_days (id, claim_id, day, place, district, da_kind, da_amount, stay_made)
          values (gen_random_uuid(), p_claim, nt, '', '', kind1, te_da(c.grade, kind1, null, c.designation), coalesce(old_key, hid))
          returning id into nd;
        end if;
      end if;
      select * into ex2 from te_hotels where day_id = nd;
      if ex2.id is not null and nd <> did and not (ex2.id = any (ids)) then
        raise exception '% already has its own room stay: remove it there, or change the dates', to_char(nt, 'FMDD Mon');
      end if;
      rid := case when nd = did then hid else coalesce(ex2.id, gen_random_uuid()) end;
      if i = 0 then anchor := rid; end if;
      insert into te_hotels (id, day_id, name, note, amount, occupancy, metro, shared_with, stay_id, stay_out)
      values (rid, nd, p_day->'hotel'->>'name', nullif(btrim(p_day->'hotel'->>'note'), ''),
        case when nights = 1 then st_total when i = nights - 1 then st_total - share * (nights - 1) else share end,
        coalesce(p_day->'hotel'->>'occupancy', 'single'), coalesce((p_day->'hotel'->>'metro')::boolean, false),
        (select id from employees where ecode = upper(trim(p_day->'hotel'->>'shared_ecode'))),
        case when nights > 1 then anchor end, case when nights > 1 then st_out end)
      on conflict (day_id) do update set id = excluded.id, name = excluded.name, note = excluded.note,
        amount = case when te_hotels.company_booking is not null then te_hotels.amount else excluded.amount end,
        occupancy = excluded.occupancy, metro = excluded.metro, shared_with = excluded.shared_with,
        stay_id = excluded.stay_id, stay_out = excluded.stay_out;
      -- A night added to a day the map called away for the day takes the staying DA, as the map gives it with a room.
      if ex2.id is null and nd <> did then
        nk := case when hm.state is not null and exists (select 1 from te_days d, unnest(string_to_array(coalesce(d.states, ''), ',')) s
                     where d.id = nd and btrim(s) <> '' and lower(btrim(s)) <> lower(hm.state)) then 'out_state_stay'
                   when hm.state is null and kind1 = 'out_state_stay' then 'out_state_stay' else 'out_state' end;
        update te_days d set da_kind = nk, da_auto = nk, da_amount = te_da(c.grade, nk, d.purpose, c.designation)
         where d.id = nd and d.da_kind = 'out_district' and d.da_auto = 'out_district';
      end if;
      keep := keep || nd;
    end loop;
    -- The bills go with the first night; nights the stay no longer has go; the check-out day keeps no night.
    update te_bills set owner_id = anchor where owner_kind = 'hotel' and owner_id = any (ids) and owner_id <> anchor;
    if old_key is not null then perform te_stay_drop(old_key, keep); end if;
    if not (did = any (keep)) then delete from te_hotels where day_id = did; end if;
  else
    -- A stay goes as a whole, from any of its nights (te_0207).
    if ex.stay_id is not null then perform te_stay_drop(ex.stay_id, null); end if;
    delete from te_hotels where day_id = did;
  end if;

  delete from te_expenses where day_id = did and id not in (select (v->>'id')::uuid from jsonb_array_elements(coalesce(p_day->'expenses', '[]')) v);
  insert into te_expenses (id, day_id, category, description, amount)
  select (v->>'id')::uuid, did, v->>'category', v->>'description', coalesce((v->>'amount')::numeric, 0)
  from jsonb_array_elements(coalesce(p_day->'expenses', '[]')) v where coalesce((v->>'amount')::numeric, 0) > 0
  on conflict (id) do update set category = excluded.category, description = excluded.description, amount = excluded.amount;

  -- Bills whose row is gone go with it; a service report with its ticket (te_0037).
  delete from te_bills b where b.claim_id = p_claim and b.owner_id not in (
    select id from te_rides where day_id in (select id from te_days where claim_id = p_claim)
    union select id from te_hotels where day_id in (select id from te_days where claim_id = p_claim)
    union select id from te_expenses where day_id in (select id from te_days where claim_id = p_claim)
    union select id from te_tickets where day_id in (select id from te_days where claim_id = p_claim))
    and b.created_at < now() - interval '1 day';
  -- Each ticket's hospital learned for everyone (te_0038).
  perform te_learn_places(did, coalesce(p_day->'tickets', '[]'));
  -- A ride or night the company booked claims nothing (te_0042).
  perform te_apply_company(p_claim);
  -- The check-out day after a night takes the staying DA too (te_0208).
  perform te_stay_checkout(p_claim);
  update te_claims set updated_at = now() where id = p_claim;
  return did;
end $function$;

-- te_delete_day
CREATE OR REPLACE FUNCTION public.te_delete_day(p_day uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cid uuid; h te_hotels;
begin
  select claim_id into cid from te_days where id = p_day;
  if cid is null or not te_can_edit(cid) then raise exception 'This claim cannot be changed now'; end if;
  -- A night of a stay of more nights: the stay is taken off first, from any of its days (te_0207).
  select * into h from te_hotels where day_id = p_day;
  if h.stay_id is not null then
    raise exception 'This day is a night of the room stay % – %: take the room stay off first',
      (select to_char(d.day, 'FMDD Mon') from te_hotels f join te_days d on d.id = f.day_id where f.id = h.stay_id), to_char(h.stay_out, 'FMDD Mon');
  end if;
  delete from te_bills where owner_id in (select id from te_rides where day_id = p_day union select id from te_hotels where day_id = p_day union select id from te_expenses where day_id = p_day);
  delete from te_days where id = p_day;
  -- A night gone: the day after it is no longer a check-out day (te_0208).
  perform te_stay_checkout(cid);
end $function$;
