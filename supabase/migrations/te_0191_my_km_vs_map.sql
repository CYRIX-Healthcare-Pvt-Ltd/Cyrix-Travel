/*
  te_0191 · My km vs map (the user, 3 Dec): on My claims, the engineer's own bike and car km over the map's for the month,
  and whether that is better than, about the same as, or higher than their team (everyone under the same reporting
  manager). The team's figure itself is never given. A month under 20 km (100 km since te_0194) shows the month before; neither, nothing.
*/
create or replace function public.te_my_km_vs_map() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := current_employee_id(); mgr uuid; m date; mine record; team numeric; peers int; mon date := date_trunc('month', now() at time zone 'Asia/Kolkata')::date;
begin
  if me is null then return null; end if;
  select reporting_manager_id into mgr from employees where id = me;
  foreach m in array array[mon, (mon - interval '1 month')::date] loop
    select sum(r.claimed_km) as claimed, sum(r.map_km) as map into mine
    from te_rides r join te_days d on d.id = r.day_id join te_claims c on c.id = d.claim_id
    where c.employee_id = me and c.month = m and r.mode in ('bike', 'car') and r.claimed_km is not null and r.map_km > 0;
    if coalesce(mine.claimed, 0) >= 20 then
      select percentile_cont(0.5) within group (order by p), count(*) into team, peers from (
        select (sum(r.claimed_km) - sum(r.map_km)) / sum(r.map_km) * 100 as p
        from te_rides r join te_days d on d.id = r.day_id join te_claims c on c.id = d.claim_id join employees e on e.id = c.employee_id
        where e.reporting_manager_id = mgr and c.employee_id <> me and c.month = m and r.mode in ('bike', 'car') and r.claimed_km is not null and r.map_km > 0
        group by c.employee_id having sum(r.claimed_km) >= 20) x;
      return jsonb_build_object('month', m, 'pct', round((mine.claimed - mine.map) / mine.map * 100),
        'vs', case when mgr is null or coalesce(peers, 0) = 0 then null
                   when (mine.claimed - mine.map) / mine.map * 100 <= team - 2 then 'better'
                   when (mine.claimed - mine.map) / mine.map * 100 <= team + 2 then 'same' else 'higher' end);
    end if;
  end loop;
  return null;
end $$;
revoke all on function public.te_my_km_vs_map() from public, anon;
grant execute on function public.te_my_km_vs_map() to authenticated;
