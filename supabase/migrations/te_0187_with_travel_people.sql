-- te_0187: the colleague list is everybody who has the Travel module (the user, 3 Dec), claimed before or not.
create or replace function public.te_with_people() returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select case when current_employee_id() is null then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'ecode', e.ecode) order by e.full_name)
    from employees e where e.is_active and e.id <> current_employee_id()
      and exists (select 1 from employee_modules em where em.employee_id = e.id and em.module_code = 'travel')), '[]'::jsonb) end;
$f$;

-- The colleague's claim checked while the ride is being typed (the user, 3 Dec: "shown at that moment itself").
create or replace function public.te_with_match(p_with uuid, p_day date, f_lat float8, f_lng float8, t_lat float8, t_lng float8) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select case when current_employee_id() is null then null else (
    select jsonb_build_object('name', e.full_name, 'ecode', e.ecode,
      'state', case when m.mode is not null then 'matched' when cd.id is null then 'waiting' else 'none' end,
      'mode', m.mode, 'amount', m.amount)
    from employees e
    left join lateral (select d2.id from te_days d2 join te_claims c2 on c2.id = d2.claim_id where c2.employee_id = e.id and d2.day = p_day limit 1) cd on true
    left join lateral (select r2.mode, r2.amount from te_days d2 join te_claims c2 on c2.id = d2.claim_id join te_rides r2 on r2.day_id = d2.id
        where c2.employee_id = e.id and d2.day = p_day and r2.mode <> 'with'
          and te_km(r2.from_lat, r2.from_lng, f_lat, f_lng) <= 1 and te_km(r2.to_lat, r2.to_lng, t_lat, t_lng) <= 1
        order by r2.seq limit 1) m on true
    where e.id = p_with) end;
$f$;
revoke all on function public.te_with_match(uuid, date, float8, float8, float8, float8) from public, anon;
grant execute on function public.te_with_match(uuid, date, float8, float8, float8, float8) to authenticated;
