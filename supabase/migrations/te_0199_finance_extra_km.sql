-- te_0199 · Finance shows extra km % (the user, 7 Dec: "show extra km % also after km"): bike and car km claimed against
-- the map's (the road chosen, else the shortest), as SW Admin's travel report counts it.
create or replace function public.te_finance(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not (te_is_finance() or te_is_admin()) then raise exception 'Finance is not open to you'; end if;
  return (
    with d as (
      select c.id claim_id, c.status, e.id emp, e.ecode, e.full_name, coalesce(nullif(btrim(e.function_name), ''), 'No cost centre') cc,
        coalesce((select sum(x.amount) from te_rides x where x.day_id = d.id), 0) travel,
        d.da_amount da,
        coalesce((select sum(x.amount) from te_hotels x where x.day_id = d.id), 0) hotel,
        coalesce((select sum(x.amount) from te_expenses x where x.day_id = d.id), 0) other,
        coalesce((select sum(case when x.mode in ('bike', 'car') then coalesce(x.claimed_km, x.map_km) else x.map_km end) from te_rides x where x.day_id = d.id), 0) km,
        coalesce((select sum(x.claimed_km) from te_rides x where x.day_id = d.id and x.mode in ('bike', 'car') and x.claimed_km is not null and coalesce(x.route_km, x.map_km) > 0), 0) chk_claimed,
        coalesce((select sum(coalesce(x.route_km, x.map_km)) from te_rides x where x.day_id = d.id and x.mode in ('bike', 'car') and x.claimed_km is not null and coalesce(x.route_km, x.map_km) > 0), 0) chk_map
      from te_days d join te_claims c on c.id = d.claim_id join employees e on e.id = c.employee_id
      where c.status <> 'draft'
        and e.ecode not in ('E6666', 'E7777', 'E8888', 'E9999') and e.full_name not ilike '%- test%'
        and (p_from is null or d.day >= p_from) and (p_to is null or d.day <= p_to)
    ), t as (select *, travel + da + hotel + other total from d),
    p as (
      select ecode, full_name, cc, count(distinct claim_id) claims, count(*) days, sum(total) total, round(sum(km), 1) km, round((sum(chk_claimed) / nullif(sum(chk_map), 0) - 1) * 100, 1) extra_pct,
        sum(travel) travel, sum(da) da, sum(hotel) hotel, sum(other) other,
        coalesce(sum(total) filter (where status in ('with_manager', 'with_coordinator', 'with_desk')), 0) pending,
        coalesce(sum(total) filter (where status = 'approved'), 0) approved,
        coalesce(sum(total) filter (where status = 'paid'), 0) paid
      from t group by emp, ecode, full_name, cc
    )
    select jsonb_build_object(
      'total', coalesce((select sum(total) from t), 0),
      'claims', (select count(distinct claim_id) from t),
      'people', (select count(distinct emp) from t),
      'km', (select round(coalesce(sum(km), 0), 1) from t),
      'extra_pct', (select round((sum(chk_claimed) / nullif(sum(chk_map), 0) - 1) * 100, 1) from t),
      'stages', (select jsonb_build_object(
          'with_manager', jsonb_build_object('amount', coalesce(sum(total) filter (where status = 'with_manager'), 0), 'claims', count(distinct claim_id) filter (where status = 'with_manager')),
          'with_coordinator', jsonb_build_object('amount', coalesce(sum(total) filter (where status = 'with_coordinator'), 0), 'claims', count(distinct claim_id) filter (where status = 'with_coordinator')),
          'with_desk', jsonb_build_object('amount', coalesce(sum(total) filter (where status = 'with_desk'), 0), 'claims', count(distinct claim_id) filter (where status = 'with_desk')),
          'approved', jsonb_build_object('amount', coalesce(sum(total) filter (where status = 'approved'), 0), 'claims', count(distinct claim_id) filter (where status = 'approved')),
          'paid', jsonb_build_object('amount', coalesce(sum(total) filter (where status = 'paid'), 0), 'claims', count(distinct claim_id) filter (where status = 'paid')),
          'sent_back', jsonb_build_object('amount', coalesce(sum(total) filter (where status in ('returned', 'recalled')), 0), 'claims', count(distinct claim_id) filter (where status in ('returned', 'recalled'))))
        from t),
      'kinds', (select jsonb_build_object('travel', coalesce(sum(travel), 0), 'da', coalesce(sum(da), 0), 'hotel', coalesce(sum(hotel), 0), 'other', coalesce(sum(other), 0)) from t),
      'centres', coalesce((select jsonb_agg(jsonb_build_object('cc', cc, 'people', n, 'claims', k, 'total', s) order by s desc)
          from (select cc, count(*) n, sum(claims) k, sum(total) s from p group by cc) x), '[]'),
      'list', coalesce((select jsonb_agg(jsonb_build_object('ecode', ecode, 'name', full_name, 'cc', cc, 'claims', claims, 'days', days, 'km', km, 'extra_pct', extra_pct,
          'total', total, 'travel', travel, 'da', da, 'hotel', hotel, 'other', other, 'pending', pending, 'approved', approved, 'paid', paid) order by total desc) from p), '[]'))
  );
end $f$;
revoke all on function public.te_finance(date, date) from public, anon;
grant execute on function public.te_finance(date, date) to authenticated;
