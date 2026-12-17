/*
  te_0216 (the user, 17 Dec): a past day with Start my day missed starts its first ride wherever the person picks. That
  place is compared with home and with where the day before ended (End my day); far from both, the claim shows a yellow
  observation (test logins first). The ends of the claim's month are already here; the last end before the month is
  added as end_before, for a missed start on the 1st.
*/
create or replace function public.te_claim_starts(p_claim uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare c te_claims;
begin
  if not te_can_see(p_claim) then raise exception 'That claim is not yours to see'; end if;
  select * into c from te_claims where id = p_claim;
  return jsonb_build_object('home', (select jsonb_build_object('lat', h.lat, 'lng', h.lng) from travel_homes h where h.employee_id = c.employee_id), 'home_limit', te_home_limit_m(),
    'from', te_rule_from('day_start_from', c.employee_id),
    'starts', coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'at', s.at, 'lat', s.lat, 'lng', s.lng, 'place', s.place,
        'home_m', (select round(te_m(h.lat, h.lng, s.lat, s.lng)) from travel_homes h where h.employee_id = s.employee_id), 'home_limit', te_home_limit_m()) order by s.day)
      from te_day_starts s where s.employee_id = c.employee_id and s.day >= c.month and s.day < (c.month + interval '1 month')::date), '[]'),
    'end_from', te_rule_from('day_end_from', c.employee_id),
    'end_first_from', te_end_first_from(c.employee_id),
    'ends', coalesce((select jsonb_agg(jsonb_build_object('day', e.day, 'at', e.at, 'lat', e.lat, 'lng', e.lng, 'place', e.place,
        'home_m', (select round(te_m(h.lat, h.lng, e.lat, e.lng)) from travel_homes h where h.employee_id = e.employee_id), 'home_limit', te_home_limit_m()) order by e.day)
      from te_day_ends e where e.employee_id = c.employee_id and e.day >= c.month and e.day < (c.month + interval '1 month')::date), '[]'),
    'end_before', (select jsonb_build_object('day', e.day, 'at', e.at, 'lat', e.lat, 'lng', e.lng, 'place', e.place)
      from te_day_ends e where e.employee_id = c.employee_id and e.day < c.month order by e.day desc, e.at desc limit 1),
    'restarts', coalesce((select jsonb_agg(jsonb_build_object('day', r.day, 'at', r.at, 'lat', r.lat, 'lng', r.lng, 'place', r.place, 'reason', r.reason,
        'ended_at', r.ended_at, 'home_m', (select round(te_m(h.lat, h.lng, r.lat, r.lng)) from travel_homes h where h.employee_id = r.employee_id), 'home_limit', te_home_limit_m()) order by r.at)
      from te_day_restarts r where r.employee_id = c.employee_id and r.day >= c.month and r.day < (c.month + interval '1 month')::date), '[]'));
end $function$;
