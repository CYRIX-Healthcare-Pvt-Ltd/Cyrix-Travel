-- te_0206 (10 Dec): Approvals showed only the newest 200 claims, and its Custom dates and Excel picked from those
-- 200 (the user, 10 Dec: Aneesh P B's team has 289, the download began mid-November). te_inbox_all gives every claim
-- in the dates chosen (null = all time), or one person's, read by the page 1,000 at a time; te_inbox stays for the
-- red count on the menu. Same columns as te_inbox.
CREATE OR REPLACE FUNCTION public.te_inbox_all(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_employee uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, month date, part integer, status text, number text, total numeric, name text, ecode text, submitted_at timestamp with time zone, waiting boolean, days integer, first_day date, last_day date, km numeric, modes text[], tickets integer, places text[], find text, deputation text, employee_id uuid, cost_centre text, route_from text, route_to text, travel numeric, da numeric, hotel numeric, other numeric, asks text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Who I am, worked out once (te_0205); every claim in the dates, no 200 cap (te_0206).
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
      and (p_employee is null or c.employee_id = p_employee)
      -- In the dates when any of its days is; one with no days yet only under All time (as the list's own filter).
      and (p_from is null or exists (select 1 from te_days d where d.claim_id = c.id and d.day between p_from and coalesce(p_to, 'infinity'::date)))
  ),
  mine as materialized (
    select * from all_mine m order by m.step or m.asks is not null desc, m.submitted_at desc nulls last, m.id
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
  from mine m order by m.step or m.asks is not null desc, m.submitted_at desc nulls last, m.id
$function$;

revoke all on function public.te_inbox_all(date, date, uuid) from public, anon;
grant execute on function public.te_inbox_all(date, date, uuid) to authenticated;
