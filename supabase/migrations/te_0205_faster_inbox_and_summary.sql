-- te_0205 (9 Dec): Travel's To approve list (te_inbox) and summary (te_summary) took 2-3 s each and used 60% of all
-- database time; uploads queued behind them and connections reached 88 of 90. Same results, measured on six logins
-- (desk, two managers, coordinator, test logins) in one snapshot: 2-4 s -> 0.05-0.7 s.
--  * te_visible_claims walked the reporting line again for every claim: now once.
--  * te_inbox picks the 200 shown first, then adds up only those; who I am is worked out once.
--  * te_summary asks te_is_desk once and the coordinator only for claims with the coordinator.
--  * te_expenses and te_tickets had no index on day_id.

create index if not exists te_expenses_day on public.te_expenses (day_id);
create index if not exists te_tickets_day on public.te_tickets (day_id);
CREATE OR REPLACE FUNCTION public.te_visible_claims()
 RETURNS TABLE(id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with me as materialized (select current_employee_id() as me, te_is_admin() or te_is_desk() or te_is_finance() as all_claims),
  down as materialized (select d from me, downline_of(me.me) d),
  cc as materialized (select lower(k.cost_centre) as cc from te_cost_centre_coordinators k, me where k.coordinator_id = me.me)
  select c.id from te_claims c join employees e on e.id = c.employee_id cross join me
  where me.all_claims or c.employee_id = me.me or c.coordinator_id = me.me
    or c.employee_id in (select d from down)
    or (c.employee_id <> me.me and lower(btrim(e.function_name)) in (select cc from cc))
$function$;

CREATE OR REPLACE FUNCTION public.te_inbox()
 RETURNS TABLE(id uuid, month date, part integer, status text, number text, total numeric, name text, ecode text, submitted_at timestamp with time zone, waiting boolean, days integer, first_day date, last_day date, km numeric, modes text[], tickets integer, places text[], find text, deputation text, employee_id uuid, cost_centre text, route_from text, route_to text, travel numeric, da numeric, hotel numeric, other numeric, asks text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Who I am, worked out once; then the 200 shown are picked first and only they are added up (te_0200, 9 Dec:
  -- the list took about 3 s and kept the database busy).
  with me as materialized (select current_employee_id() as me, te_is_desk() as desk),
  all_mine as (
    select c.*, e.full_name, e.ecode, nullif(trim(e.function_name), '') as cost_centre,
      (c.status = 'with_manager' and e.reporting_manager_id = me.me)
      or (case when c.status = 'with_coordinator' then te_claim_coordinator(c.id) = me.me else false end)
      or (c.status = 'with_desk' and me.desk) as step,
      -- The person asks the manager to edit or delete it (te_0094).
      case when e.reporting_manager_id = me.me then
        case when c.recall_requested_at is not null then 'edit' when c.delete_requested_at is not null then 'delete' end end as asks
    from te_claims c join employees e on e.id = c.employee_id cross join me
    where c.status <> 'draft' and c.employee_id <> me.me and c.id in (select v.id from te_visible_claims() v)
  ),
  mine as materialized (
    select * from all_mine m order by m.step or m.asks is not null desc, m.submitted_at desc nulls last limit 200
  )
  select m.id, m.month, m.part, m.status, m.number, te_total(m.id), m.full_name, m.ecode, m.submitted_at, m.step or m.asks is not null,
    (select count(*)::int from te_days d where d.claim_id = m.id),
    (select min(day) from te_days d where d.claim_id = m.id),
    (select max(day) from te_days d where d.claim_id = m.id),
    (select coalesce(sum(case when r.mode in ('bike', 'car') then coalesce(r.claimed_km, r.map_km) else r.map_km end), 0)
       from te_rides r join te_days d on d.id = r.day_id where d.claim_id = m.id),
    (select coalesce(array_agg(distinct r.mode), '{}') from te_rides r join te_days d on d.id = r.day_id where d.claim_id = m.id),
    (select count(distinct t.ticket_no)::int from te_tickets t join te_days d on d.id = t.day_id where d.claim_id = m.id),
    te_claim_places(m.id), te_claim_find(m.id), te_claim_deputation(m.id),
    m.employee_id, m.cost_centre,
    -- Where it started: the first ride's from.
    (select split_part(r.from_name, ',', 1) from te_rides r join te_days d on d.id = r.day_id where d.claim_id = m.id order by d.day, r.seq limit 1),
    -- Where it ended: the last ride's to, or where that ride left from when it went home.
    (select split_part(case when lower(trim(split_part(r.to_name, ',', 1))) = 'home' then r.from_name else r.to_name end, ',', 1)
       from te_rides r join te_days d on d.id = r.day_id where d.claim_id = m.id order by d.day desc, r.seq desc limit 1),
    (select coalesce(sum(r.amount), 0) from te_rides r join te_days d on d.id = r.day_id where d.claim_id = m.id),
    (select coalesce(sum(d.da_amount), 0) from te_days d where d.claim_id = m.id),
    (select coalesce(sum(h.amount), 0) from te_hotels h join te_days d on d.id = h.day_id where d.claim_id = m.id),
    (select coalesce(sum(x.amount), 0) from te_expenses x join te_days d on d.id = x.day_id where d.claim_id = m.id),
    case when not m.step then m.asks end
  from mine m order by m.step or m.asks is not null desc, m.submitted_at desc nulls last limit 200
$function$;

CREATE OR REPLACE FUNCTION public.te_summary(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := current_employee_id(); g text; r te_grade_rules; v_desk boolean := te_is_desk();
begin
  if not travel_has_access() then raise exception 'Travel Expense is not open to you yet'; end if;
  select grade into g from employees where id = me;
  r := te_rule(g);
  return jsonb_build_object(
    'mine', (
      with d as (
        select d.id, d.claim_id, c.status,
          coalesce((select sum(x.amount) from te_rides x where x.day_id = d.id), 0) as travel,
          d.da_amount as da,
          coalesce((select sum(x.amount) from te_hotels x where x.day_id = d.id), 0) as hotel,
          coalesce((select sum(x.amount) from te_expenses x where x.day_id = d.id), 0) as other
        from te_days d join te_claims c on c.id = d.claim_id
        where c.employee_id = me and c.status <> 'draft'
          and (p_from is null or d.day >= p_from) and (p_to is null or d.day <= p_to)
      ), t as (select *, travel + da + hotel + other as total from d)
      select jsonb_build_object(
        'claimed', coalesce(sum(total), 0),
        'sent_back', coalesce(sum(total) filter (where status in ('returned', 'recalled')), 0),
        'pending', coalesce(sum(total) filter (where status in ('with_manager', 'with_coordinator', 'with_desk')), 0),
        'approved', coalesce(sum(total) filter (where status = 'approved'), 0),
        'paid', coalesce(sum(total) filter (where status = 'paid'), 0),
        'claims', count(distinct claim_id),
        'travel', coalesce(sum(travel), 0), 'da', coalesce(sum(da), 0), 'hotel', coalesce(sum(hotel), 0), 'other', coalesce(sum(other), 0),
        'days', count(*),
        'tickets', (select count(distinct k.ticket_no) from te_tickets k where k.day_id in (select id from t)),
        'km', (select coalesce(sum(case when x.mode in ('bike', 'car') then coalesce(x.claimed_km, x.map_km) else x.map_km end), 0) from te_rides x where x.day_id in (select id from t)),
        'bike_km', (select coalesce(sum(x.claimed_km), 0) from te_rides x where x.day_id in (select id from t) and x.mode = 'bike'),
        'car_km', (select coalesce(sum(x.claimed_km), 0) from te_rides x where x.day_id in (select id from t) and x.mode = 'car'),
        'auto', (select coalesce(sum(x.fare), 0) from te_rides x where x.day_id in (select id from t) and x.mode = 'auto'),
        'phone', (select coalesce(sum(x.amount), 0) from te_expenses x where x.day_id in (select id from t) and x.category in (select label from te_expense_kinds where role = 'phone')))
      from t),
    'limits', jsonb_build_object('grade', g, 'bike_km', r.bike_km_month, 'car_km', r.car_km_month,
      'auto', (te_pol('auto_month'))::text::numeric, 'phone', (te_pol('phone_month'))::text::numeric),
    'scope', case when te_is_admin() or v_desk then 'all' else 'team' end,
    'team', coalesce((
      select jsonb_agg(p order by p->>'name') from (
        select jsonb_build_object('ecode', e.ecode, 'name', e.full_name,
          'claims', count(distinct c.id),
          'claimed', sum(v.total),
          'pending', coalesce(sum(v.total) filter (where c.status in ('with_manager', 'with_coordinator', 'with_desk')), 0),
          'approved', coalesce(sum(v.total) filter (where c.status = 'approved'), 0),
          'paid', coalesce(sum(v.total) filter (where c.status = 'paid'), 0),
          'waiting', count(distinct c.id) filter (where (c.status = 'with_manager' and e.reporting_manager_id = me)
              or (case when c.status = 'with_coordinator' then te_claim_coordinator(c.id) = me else false end)
              or (c.status = 'with_desk' and v_desk))) p
        from te_days d
        join te_claims c on c.id = d.claim_id
        join employees e on e.id = c.employee_id
        cross join lateral (select coalesce((select sum(x.amount) from te_rides x where x.day_id = d.id), 0) + d.da_amount
            + coalesce((select sum(x.amount) from te_hotels x where x.day_id = d.id), 0)
            + coalesce((select sum(x.amount) from te_expenses x where x.day_id = d.id), 0) as total) v
        where c.employee_id <> me and c.status <> 'draft' and c.id in (select v.id from te_visible_claims() v)
          and (p_from is null or d.day >= p_from) and (p_to is null or d.day <= p_to)
        group by e.id, e.ecode, e.full_name) s), '[]'));
end $function$;
