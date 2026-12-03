/* te_0196 · Approvals people list: each person's face and this month's km over the map (the user, 4 Dec: "if profile pic is
   there show it but the round border should be their band km color"). Only people whose claims the caller can see;
   the % only at 100 km or more, as on their own card (te_0194/0195). */
create or replace function public.te_people_km(p_ids uuid[])
returns table (employee_id uuid, avatar text, pct numeric)
language sql stable security definer set search_path = public as $$
  with p as (
    select distinct c.employee_id from te_claims c
    where c.employee_id = any(p_ids) and c.id in (select v.id from te_visible_claims() v)
  ), mon as (select date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date m)
  select p.employee_id, e.avatar,
    (select case when sum(r.claimed_km) >= 100 then round((sum(r.claimed_km) - sum(r.map_km)) / sum(r.map_km) * 100) end
     from te_rides r join te_days d on d.id = r.day_id join te_claims c on c.id = d.claim_id cross join mon
     where c.employee_id = p.employee_id and c.month = mon.m and r.mode in ('bike', 'car') and r.claimed_km is not null and r.map_km > 0)
  from p join employees e on e.id = p.employee_id
$$;
revoke all on function public.te_people_km(uuid[]) from public, anon;
grant execute on function public.te_people_km(uuid[]) to authenticated;
