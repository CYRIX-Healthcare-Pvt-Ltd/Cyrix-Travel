/*
  te_0193 · Away from the home state (the user, 3–4 Dec: "i want state only bcz i want to see who manipulates DA").
  A person is flagged when, in the last 15 days, none of their sent-in claim days was in their home's state (te_0192),
  no approved deputation or special duty covers those days, and they have been claiming for 15 days before that.
  Drafts are listed but neither flag nor count (the user: "better show draft also").
  Only the claim shows it, as an observation for the approvers; no mail (the user, 4 Dec: "mail not needed").
*/
create or replace function public.te_far_home(p_emp uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with h as (select * from travel_homes where employee_id = p_emp and state is not null),
  w as (select (now() at time zone 'Asia/Kolkata')::date - 15 as f, (now() at time zone 'Asia/Kolkata')::date as t),
  d as (
    select k.number, k.status, d.day, d.district, d.states, d.da_kind, d.da_amount,
           (k.status = 'draft') as draft,
           (d.states is not null and position(h.state in d.states) > 0) as home,
           (select g.da_in_district from te_grade_rules g where g.grade = k.grade) as in_rate
    from te_days d join te_claims k on k.id = d.claim_id cross join h cross join w
    where k.employee_id = p_emp and d.day between w.f and w.t and k.status <> 'recalled'
  )
  select case
    when not exists (select 1 from h) then null
    when exists (select 1 from te_deputations x, w where x.employee_id = p_emp and x.status = 'approved' and x.from_day <= w.t and x.to_day >= w.f)
      or exists (select 1 from te_duties x, w where x.employee_id = p_emp and x.status = 'approved' and x.from_day <= w.t and x.to_day >= w.f) then null
    when (select min(dd.day) from te_days dd join te_claims kk on kk.id = dd.claim_id where kk.employee_id = p_emp) > (select f - 15 from w) then null
    when not exists (select 1 from d where not draft and states is not null) or exists (select 1 from d where not draft and home) then null
    else jsonb_build_object(
      'home_state', (select state from h), 'home_district', (select district from h), 'set_at', (select set_at from h),
      'from', (select f from w), 'to', (select t from w),
      'states', (select string_agg(distinct s, ', ') from d, unnest(string_to_array(d.states, ', ')) s where not d.draft),
      'extra', (select coalesce(sum(greatest(da_amount - in_rate, 0)), 0) from d where not draft and not home and in_rate is not null),
      'days', (select jsonb_agg(jsonb_build_object('day', day, 'number', number, 'draft', draft, 'district', district, 'states', states,
                 'da_kind', da_kind, 'da', da_amount, 'in_rate', in_rate,
                 'extra', case when home or in_rate is null then 0 else greatest(da_amount - in_rate, 0) end) order by day) from d))
  end
$$;
revoke all on function public.te_far_home(uuid) from public, anon;

-- The claim shows it while the claim has a day in the 15 days.
do $$
declare f text; a1 text := $q$'policy', (select jsonb_object_agg(key, value) from te_policy),$q$;
begin
  f := pg_get_functiondef((select p.oid from pg_proc p where proname = 'te_claim' and pronargs = 1));
  if position(a1 in f) = 0 then raise exception 'te_claim changed'; end if;
  if position($q$'far_home'$q$ in f) = 0 then
    f := replace(f, a1, $q$'far_home', case when exists (select 1 from te_days dd where dd.claim_id = c.id and dd.day >= (now() at time zone 'Asia/Kolkata')::date - 15) then te_far_home(c.employee_id) end,
    $q$ || a1);
    execute f;
  end if;
end $$;
