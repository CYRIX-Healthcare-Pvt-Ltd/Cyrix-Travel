-- =====================================================================
-- Travel · te_0180 · how far from home each day started and ended
--
-- The user, 1 Dec 2026: "here user and manager should know from home location how much km long it started".
--
-- - te_claim_starts also gives the claimant's saved home and the home circle, so a claim's day shows how far from
--   home its first ride started, its last ride ended, and each stop is.
-- - te_claims_away(claims): per claim, the days whose first ride started outside the home circle (a trip's later
--   day left out), for the Approvals list. Only claims the caller may see.
-- =====================================================================

do $$
declare f text; g text;
begin
  f := pg_get_functiondef('public.te_claim_starts(uuid)'::regprocedure);
  g := replace(f, 'return jsonb_build_object(',
    'return jsonb_build_object(''home'', (select jsonb_build_object(''lat'', h.lat, ''lng'', h.lng) from travel_homes h where h.employee_id = c.employee_id), ''home_limit'', te_home_limit_m(),');
  if g = f then raise exception 'te_claim_starts is not as expected; nothing changed'; end if;
  execute g;
end $$;

create or replace function public.te_claims_away(p_claims uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.claim_id, x.n), '{}'::jsonb) from (
    select d.claim_id, count(*)::int as n
      from te_days d
      join te_claims k on k.id = d.claim_id
      join travel_homes h on h.employee_id = k.employee_id
      cross join lateral (select r.from_lat, r.from_lng from te_rides r where r.day_id = d.id and r.from_lat is not null order by r.seq limit 1) f
     where d.claim_id = any(p_claims) and d.continues_day is null and te_can_see(d.claim_id)
       and te_m(h.lat, h.lng, f.from_lat, f.from_lng) > te_home_limit_m()
     group by d.claim_id) x;
$$;
revoke all on function public.te_claims_away(uuid[]) from public, anon;
grant execute on function public.te_claims_away(uuid[]) to authenticated;
