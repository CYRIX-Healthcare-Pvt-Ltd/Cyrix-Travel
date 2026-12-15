-- te_0215 (15 Dec): late counted from the claim's oldest day + 1 month (not the 5th of the next month); oldest day decides.

CREATE OR REPLACE FUNCTION public.te_submit(p_claim uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c te_claims; due date; late int := 0; steps jsonb := te_pol('late_pct'); over numeric := (te_pol('bill_over'))::text::numeric; missing text;
  aurum boolean; worst date; nxt text; near_m numeric := coalesce((te_pol('photo_near_m'))::text::numeric, 500); lim int := coalesce((te_pol('photo_skips'))::text::int, 3); used int;
begin
  select * into c from te_claims where id = p_claim;
  if not te_can_edit(p_claim) then raise exception 'This claim cannot be sent now'; end if;
  if not exists (select 1 from te_days where claim_id = p_claim) then raise exception 'Add at least one day first'; end if;
  -- End my day for each day started or photographed (te_0150).
  select string_agg(to_char(d.day, 'FMDD Mon'), ', ' order by d.day) into missing
    from te_days d
   where d.claim_id = p_claim and d.day >= coalesce(te_end_first_from(c.employee_id), '2999-12-31')
     and (exists (select 1 from te_day_starts s where s.employee_id = c.employee_id and s.day = d.day)
          or exists (select 1 from te_visit_photos v where v.employee_id = c.employee_id and v.day = d.day))
     and not exists (select 1 from te_day_ends e where e.employee_id = c.employee_id and e.day = d.day);
  if missing is not null then raise exception 'End my day for % first', missing; end if;
  -- Bills the policy asks for, each named (the user, 19 Oct: "don't know in which is having error").
  select string_agg(item, '; ' order by ord, item) into missing from (
    select d.day as ord, to_char(d.day, 'FMDD Mon') || ' · ' || case r.mode when 'taxi_bike' then 'Uber / Taxi bike' when 'taxi' then 'Uber / Taxi car' else initcap(r.mode) end || ' ride ' || split_part(coalesce(r.from_name, '—'), ',', 1) || ' → ' || split_part(coalesce(r.to_name, '—'), ',', 1) as item
    from te_rides r join te_days d on d.id = r.day_id
    where d.claim_id = p_claim and r.same_ticket is null and r.mode not in ('bike', 'car') and (r.amount > over or r.mode = 'taxi_bike') and not exists (select 1 from te_bills b where b.owner_id = r.id)
    union all
    select d.day, to_char(d.day, 'FMDD Mon') || ' · Hotel night' from te_hotels h join te_days d on d.id = h.day_id
    where d.claim_id = p_claim and h.stay_id is null and h.amount > over and not exists (select 1 from te_bills b where b.owner_id = h.id)
    union all
    -- A stay of more nights (te_0207): one bill, on its first night, for the stay's total.
    select d.day, to_char(d.day, 'FMDD Mon') || ' – ' || to_char(h.stay_out, 'FMDD Mon') || ' · Room stay' from te_hotels h join te_days d on d.id = h.day_id
    where d.claim_id = p_claim and h.stay_id = h.id and (select sum(s.amount) from te_hotels s where s.stay_id = h.id) > over
      and not exists (select 1 from te_bills b where b.owner_id = h.id)
    union all
    select d.day, to_char(d.day, 'FMDD Mon') || ' · ' || x.category from te_expenses x join te_days d on d.id = x.day_id
    where d.claim_id = p_claim and (x.amount > over or x.category in (select label from te_expense_kinds where bill_always)) and not exists (select 1 from te_bills b where b.owner_id = x.id)
  ) s;
  if missing is not null then raise exception 'Attach the bill for %', missing; end if;
  -- A ride whose purpose asks for a ticket ID names its ticket (te_0060; te_0105 by the tick, not the name).
  select string_agg(to_char(d.day, 'FMDD Mon') || ' · ' || initcap(r.mode) || ' ride ' || split_part(coalesce(r.from_name, '—'), ',', 1) || ' → ' || split_part(coalesce(r.to_name, '—'), ',', 1), '; ' order by d.day, r.seq)
    into missing
    from te_rides r join te_days d on d.id = r.day_id
   where d.claim_id = p_claim and te_needs_ticket(r.purpose)
     and not exists (select 1 from te_tickets t where t.id = r.id and btrim(t.ticket_no) <> '');
  if missing is not null then raise exception 'Enter the ticket ID for %', missing; end if;
  -- A bike or car ride claimed over the map's km and 1 km for every started 10 km of it carries a Google Maps screenshot (te_0140, te_0142).
  select string_agg(to_char(d.day, 'FMDD Mon') || ' · ' || initcap(r.mode) || ' ' || split_part(coalesce(r.from_name, '—'), ',', 1) || ' → ' || split_part(coalesce(r.to_name, '—'), ',', 1), '; ' order by d.day, r.seq)
    into missing
    from te_rides r join te_days d on d.id = r.day_id
   where d.claim_id = p_claim and r.mode in ('bike', 'car') and r.map_km > 0
     -- Rides from 10 Nov (the user, 9 Nov: "from 2mrws claim only needed, todays unsend no issue").
     -- The test accounts any day (the user, 9 Nov: "for test accounts there is not date or starting").
     and (d.day >= date '2026-11-10' or te_is_test(c.employee_id))
     and r.claimed_km > te_km_allowed(r.map_km)
     and not exists (select 1 from te_route_shots s where s.claim_id = p_claim and s.ride_id = r.id and s.places in ('match', 'named', 'unread'));
  if missing is not null then raise exception 'Add the Google Maps screenshot for %', missing; end if;
  -- No more than the screenshot's km, nor a screenshot of other points than the ride's (te_0141).
  select string_agg(to_char(d.day, 'FMDD Mon') || ' · ' || initcap(r.mode) || ' ' || split_part(coalesce(r.from_name, '—'), ',', 1) || ' → ' || split_part(coalesce(r.to_name, '—'), ',', 1), '; ' order by d.day, r.seq)
    into missing
    from te_rides r join te_days d on d.id = r.day_id join te_route_shots s on s.claim_id = p_claim and s.ride_id = r.id
   where d.claim_id = p_claim and s.km is not null and r.claimed_km > s.km + 0.5;
  if missing is not null then raise exception 'The km is more than the Google Maps screenshot for %', missing; end if;
  -- Remarks on every flight, train and hotel night (te_0042; the user, 21 Oct).
  select string_agg(item, '; ' order by ord, item) into missing from (
    select d.day as ord, to_char(d.day, 'FMDD Mon') || ' · ' || initcap(r.mode) || ' ' || split_part(coalesce(r.from_name, '—'), ',', 1) || ' → ' || split_part(coalesce(r.to_name, '—'), ',', 1) as item
    from te_rides r join te_days d on d.id = r.day_id
    where d.claim_id = p_claim and r.mode in ('flight', 'train') and coalesce(btrim(r.note), '') = ''
    union all
    select d.day, to_char(d.day, 'FMDD Mon') || ' · Hotel night' from te_hotels h join te_days d on d.id = h.day_id
    where d.claim_id = p_claim and coalesce(btrim(h.note), '') = '' and (h.stay_id is null or h.stay_id = h.id)
  ) s;
  if missing is not null then raise exception 'Write the remarks for %', missing; end if;
  -- Visit photos (te_0082, te_0092): a ride for a purpose needing one has its own photo that day within reach, or "Photo not possible" with a reason.
  if coalesce((te_pol('visit_photos'))::text::boolean, false) then
    select string_agg(to_char(d.day, 'FMDD Mon') || ' · ' || initcap(r.mode) || ' ride ' || split_part(coalesce(r.from_name, '—'), ',', 1) || ' → ' || split_part(coalesce(r.to_name, '—'), ',', 1), '; ' order by d.day, r.seq)
      into missing
      from te_rides r join te_days d on d.id = r.day_id
     where d.claim_id = p_claim and r.purpose in (select label from te_purposes where photo_needed)
       and r.to_lat is not null and not exists (select 1 from te_days dd join te_claims cc on cc.id = dd.claim_id join te_day_ends e on e.employee_id = cc.employee_id and e.day = dd.day where dd.id = r.day_id and te_m(e.lat, e.lng, r.to_lat, r.to_lng) <= 100 and not exists (select 1 from te_rides z where z.day_id = r.day_id and z.seq > r.seq and z.to_lat is not null)) and (lower(btrim(split_part(coalesce(r.to_name, ''), ',', 1))) <> 'home'
       or (d.day >= coalesce((te_pol('home_mid_photo_from') #>> '{}')::date, '2999-12-31') and exists (select 1 from te_rides y where y.day_id = r.day_id and y.seq > r.seq and y.to_lat is not null)))
       and coalesce(btrim(r.photo_skip), '') = ''
       and r.id in (select te_rides_without_photo(p_claim));
    if missing is not null then raise exception 'Take the visit photo, or choose Photo not possible, for %', missing; end if;
    if coalesce(te_pol('photo_after') #>> '{}', 'block') = 'block' then
      select count(*) into used from te_rides r join te_days d on d.id = r.day_id join te_claims k on k.id = d.claim_id
       where k.employee_id = c.employee_id and k.month = c.month and coalesce(btrim(r.photo_skip), '') <> '' and (k.id = p_claim or k.status <> 'draft');
      -- A day with no Start my day and no photos began from a place without proof: one more (te_0169).
      used := used + (select count(*) from te_days d join te_claims k on k.id = d.claim_id where k.employee_id = c.employee_id and k.month = c.month and coalesce(btrim(d.start_skip), '') <> '' and (k.id = p_claim or k.status <> 'draft'));
      lim := te_skip_limit(c.employee_id, c.month);
      if used > lim then raise exception 'Photo not possible is chosen % times in %. The limit is % a month', used, to_char(c.month, 'FMMonth'), lim; end if;
    end if;
  end if;
  aurum := coalesce((select grade ~ '^E[1-6]$' from employees where id = c.employee_id), false);
  if aurum then
    /* Aurum (te_0168; the user, 20 Nov): each day within 45 days of its date, and an outstation day within 7 days of
       the End my day of the trip's last day (a run of outstation days in a row). Late days take the late % by the
       month started past the window, as Cyrix claims do; later than the steps allow is refused. */
    select min(dl) into worst from (
      select d.day + 45 as dl from te_days d where d.claim_id = p_claim
      union all
      select coalesce(e.day, r.last_day) + 7 from (
        select d.day, (select min(x.day) from te_days x where x.claim_id = p_claim and x.da_kind like 'aurum%' and x.day >= d.day
                         and not exists (select 1 from te_days y where y.claim_id = p_claim and y.day = x.day + 1 and y.da_kind like 'aurum%')) as last_day
        from te_days d where d.claim_id = p_claim and d.da_kind like 'aurum%') r
      left join te_day_ends e on e.employee_id = c.employee_id and e.day = r.last_day) w;
    if current_date > worst then
      late := ceil((current_date - worst) / 30.0)::int;
      if late > jsonb_array_length(steps) then raise exception 'This claim is more than % months past its last date and cannot be claimed', jsonb_array_length(steps); end if;
      late := (steps->>(late - 1))::int;
    end if;
  else
  -- Late (te_0215; the user, 15 Dec: "from the date of visit 1 month before, not fixed date"): due a month after the
  -- claim's oldest day, which decides for the whole claim; 1, 2, 3 months after that take the late steps; later is refused.
  due := ((select min(d.day) from te_days d where d.claim_id = p_claim) + interval '1 month')::date;
  if current_date > due then
    late := ((extract(year from age(current_date, due)) * 12 + extract(month from age(current_date, due)))::int) + 1;
    if late > jsonb_array_length(steps) then raise exception 'This claim''s first day is more than % months past its last date and cannot be claimed', jsonb_array_length(steps); end if;
    late := (steps->>(late - 1))::int;
  end if;
  end if;
  /* A director as the reporting manager (0306): straight to the coordinator, or the Travel Desk (te_0168; the user, 20 Nov). */
  nxt := case when exists (select 1 from employees e join employees m on m.id = e.reporting_manager_id where e.id = c.employee_id and m.is_director)
              then case when te_claim_coordinator(p_claim) is not null then 'with_coordinator' else 'with_desk' end else 'with_manager' end;
  update te_claims set status = nxt, submitted_at = now(), late_pct = late, return_note = null,
    number = coalesce(number, te_number(nextval('te_claim_seq')::int)),
    updated_at = now()
  where id = p_claim returning number into c.number;
  return c.number;
end $function$
;
