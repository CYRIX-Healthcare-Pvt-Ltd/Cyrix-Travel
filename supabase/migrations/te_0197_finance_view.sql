-- te_0197 · Finance (the user, 7 Dec: "travel desk managers ... they are the finance managers ... dont need approval
-- access ... overall organisation summary, good and easy dashboard"). A view-only role, travel_finance, given in Travel
-- policy → Finance by SW Admin or ACC Admin. te_finance returns the whole company's claimed money for the days in a
-- range (as Summary counts them): by stage, by expense type, by cost centre and by person. Drafts and test logins left out.

alter table public.user_roles drop constraint if exists user_roles_role_check;
alter table public.user_roles add constraint user_roles_role_check check (role = any (array['hr_admin', 'super_admin',
  'sw_admin', 'it_admin', 'mkt_admin', 'acc_admin', 'travel_desk', 'travel_finance']));

create or replace function public.te_is_finance() returns boolean
language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from user_roles where employee_id = current_employee_id() and role = 'travel_finance')
$f$;
revoke all on function public.te_is_finance() from public, anon;
grant execute on function public.te_is_finance() to authenticated;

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
        coalesce((select sum(x.amount) from te_expenses x where x.day_id = d.id), 0) other
      from te_days d join te_claims c on c.id = d.claim_id join employees e on e.id = c.employee_id
      where c.status <> 'draft'
        and e.ecode not in ('E6666', 'E7777', 'E8888', 'E9999') and e.full_name not ilike '%- test%'
        and (p_from is null or d.day >= p_from) and (p_to is null or d.day <= p_to)
    ), t as (select *, travel + da + hotel + other total from d),
    p as (
      select ecode, full_name, cc, count(distinct claim_id) claims, count(*) days, sum(total) total,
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
      'list', coalesce((select jsonb_agg(jsonb_build_object('ecode', ecode, 'name', full_name, 'cc', cc, 'claims', claims, 'days', days,
          'total', total, 'travel', travel, 'da', da, 'hotel', hotel, 'other', other, 'pending', pending, 'approved', approved, 'paid', paid) order by total desc) from p), '[]'))
  );
end $f$;
revoke all on function public.te_finance(date, date) from public, anon;
grant execute on function public.te_finance(date, date) to authenticated;

-- Who has Finance, and giving or taking it: SW Admin or ACC Admin, as with the Travel Desk.
create or replace function public.te_finance_people() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not te_is_admin() then raise exception 'Only SW Admin or ACC Admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('ecode', e.ecode, 'name', e.full_name) order by e.full_name)
    from user_roles u join employees e on e.id = u.employee_id where u.role = 'travel_finance'), '[]');
end $f$;
revoke all on function public.te_finance_people() from public, anon;
grant execute on function public.te_finance_people() to authenticated;

create or replace function public.te_set_finance(p_ecode text, p_on boolean) returns void
language plpgsql security definer set search_path to 'public' as $f$
declare e uuid;
begin
  if not te_is_admin() then raise exception 'Only SW Admin or ACC Admin'; end if;
  select id into e from employees where ecode = upper(trim(p_ecode));
  if e is null then raise exception 'No one with the code %', p_ecode; end if;
  if p_on then insert into user_roles (employee_id, role) values (e, 'travel_finance') on conflict do nothing;
  else delete from user_roles where employee_id = e and role = 'travel_finance'; end if;
end $f$;
revoke all on function public.te_set_finance(text, boolean) from public, anon;
grant execute on function public.te_set_finance(text, boolean) to authenticated;

-- Finance also sees every claim the Travel Desk sees, to open and read (the user, 7 Dec: "like they can see, no approve
-- just view options"): in Approvals, the claim, its bills and its visit photos. can_decide and is_desk stay the desk's,
-- so no Approve, Send back, Adjust or Mark paid appears for them.
create or replace function public.te_visible_claims() returns table(id uuid)
language sql stable security definer set search_path to 'public' as $function$
  with me as (select current_employee_id() as me, te_is_admin() or te_is_desk() or te_is_finance() as all_claims)
  select c.id from te_claims c join employees e on e.id = c.employee_id cross join me
  where me.all_claims or c.employee_id = me.me or c.coordinator_id = me.me
    or c.employee_id in (select d from downline_of(me.me) d)
    or exists (select 1 from te_cost_centre_coordinators k
               where lower(k.cost_centre) = lower(btrim(e.function_name)) and k.coordinator_id = me.me and k.coordinator_id <> c.employee_id)
$function$;

create or replace function public.te_can_see(p_claim uuid) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select exists (
    select 1 from te_claims c where c.id = p_claim and (
      c.employee_id = current_employee_id() or te_is_admin() or te_is_desk() or te_is_finance()
      or is_in_my_downline(c.employee_id)
      or te_claim_coordinator(c.id) = current_employee_id() or c.coordinator_id = current_employee_id()))
$function$;

create or replace function public.te_can_see_visits(p_emp uuid) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select p_emp = current_employee_id() or te_is_admin() or te_is_desk() or te_is_finance()
    or exists (select 1 from te_claims c where c.employee_id = p_emp and c.status <> 'draft' and te_can_see(c.id))
$function$;
