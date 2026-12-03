/*
  te_0185 · Km vs map shows each person's Claimed ₹ (the user, 3 Dec: "show claimed amount also, ie if travel desk
  approved that amount, if not then manager approved, if not what eng claimed"). An approver's change rewrites the
  amount in place (te_adjustments keeps the old one), so the amount on the claim now is already the latest word:
  Travel Desk's, else the manager's, else the engineer's. Per person, for the days in the period (drafts left out
  as everywhere in this report): rides (home↔work and company-booked rides claim nothing) + DA + room stay + other
  expenses.
*/
do $$
declare f text; a text := $q$'longer_n', coalesce(l.n, 0)$q$;
begin
  f := pg_get_functiondef('public.te_km_report(date, date, uuid, boolean)'::regprocedure);
  if position(a in f) = 0 then raise exception 'te_km_report changed'; end if;
  f := replace(f, a, $q$'claim_amount', round(coalesce((select sum(coalesce(d.da_amount, 0)
            + (select coalesce(sum(case when r.commute or r.company_booking is not null then 0 else r.amount end), 0) from te_rides r where r.day_id = d.id)
            + (select coalesce(sum(h.amount), 0) from te_hotels h where h.day_id = d.id)
            + (select coalesce(sum(x.amount), 0) from te_expenses x where x.day_id = d.id))
          from dd join te_days d on d.id = dd.id where dd.employee_id = e.id), 0)),
        $q$ || a);
  execute f;
end $$;
