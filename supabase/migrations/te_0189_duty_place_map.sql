-- te_0189: the special duty's place is picked on the map, as every place in Travel (the user, 3 Dec).
alter table public.te_duties add column if not exists place_lat float8, add column if not exists place_lng float8;
drop function if exists public.te_duty_request(text, text, date, date, numeric, text, text);
drop function if exists public.te_duty_assign(uuid[], text, text, date, date, numeric, text, text);

create or replace function public.te_duty_request(p_name text, p_place text, p_from date, p_to date, p_da numeric, p_path text, p_letter text, p_lat float8, p_lng float8)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := current_employee_id(); e employees; v te_duties;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into e from employees where id = me;
  if e.reporting_manager_id is null then raise exception 'You have no reporting manager to approve it'; end if;
  if p_lat is null or p_lng is null then raise exception 'Choose the place on the map'; end if;
  perform te_duty_check(me, p_name, p_place, p_from, p_to, p_da, null);
  if coalesce(p_path, '') not like me::text || '/%' then raise exception 'Upload the approval letter'; end if;
  insert into te_duties (employee_id, place_lat, place_lng, name, place, from_day, to_day, da, letter_path, letter_name)
  values (me, p_lat, p_lng, btrim(p_name), btrim(p_place), p_from, p_to, round(p_da), p_path, nullif(btrim(coalesce(p_letter, '')), ''))
  returning * into v;
  perform te_dep_tell(e.reporting_manager_id, 'Special duty from ' || split_part(e.full_name, ' ', 1) || ' · ' || v.name,
    v.place || ' · ' || te_dep_range(v.from_day, v.to_day) || ' · ₹' || to_char(v.da, 'FM99,990') || ' a day', '/travel/approvals?view=duty', me);
  return v.id;
end $$;

create or replace function public.te_duty_assign(p_people uuid[], p_name text, p_place text, p_from date, p_to date, p_da numeric, p_path text, p_letter text, p_lat float8, p_lng float8)
returns int language plpgsql security definer set search_path = public as $$
declare me uuid := current_employee_id(); p uuid; v te_duties; n int := 0; mine text := (select full_name from employees where id = me);
begin
  if me is null then raise exception 'Sign in first'; end if;
  if coalesce(array_length(p_people, 1), 0) = 0 then raise exception 'Choose the people'; end if;
  if coalesce(p_path, '') not like me::text || '/%' then raise exception 'Upload the approval letter'; end if;
  if p_lat is null or p_lng is null then raise exception 'Choose the place on the map'; end if;
  foreach p in array p_people loop
    if p = me then raise exception 'Your own special duty is asked of your manager'; end if;
    if not (is_in_my_downline(p) or te_is_admin()) then
      raise exception '% is not in your team', coalesce((select full_name from employees where id = p), 'That person');
    end if;
    perform te_duty_check(p, p_name, p_place, p_from, p_to, p_da, null);
  end loop;
  foreach p in array p_people loop
    insert into te_duties (employee_id, place_lat, place_lng, name, place, from_day, to_day, da, letter_path, letter_name, status, assigned_by, decided_by, decided_at)
    values (p, p_lat, p_lng, btrim(p_name), btrim(p_place), p_from, p_to, round(p_da), p_path, nullif(btrim(coalesce(p_letter, '')), ''), 'approved', me, me, now())
    returning * into v;
    perform te_dep_tell(p, split_part(mine, ' ', 1) || ' assigned you ' || v.name,
      v.place || ' · ' || te_dep_range(v.from_day, v.to_day) || ' · DA ₹' || to_char(v.da, 'FM99,990') || ' a day', '/travel/profile?tab=duty', me);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.te_duty_request(text, text, date, date, numeric, text, text, float8, float8) from public, anon;
grant execute on function public.te_duty_request(text, text, date, date, numeric, text, text, float8, float8) to authenticated;
revoke all on function public.te_duty_assign(uuid[], text, text, date, date, numeric, text, text, float8, float8) from public, anon;
grant execute on function public.te_duty_assign(uuid[], text, text, date, date, numeric, text, text, float8, float8) to authenticated;

/*
  Withdraw, the letter in the claim, and the mail (the user, 3 Dec).
  - The manager withdraws an approved duty from a date, with a reason: days before it keep the duty (to_day moves back);
    from its first day, the duty is cancelled. Refused when days from that date are already claimed with the duty DA.
  - The engineer asks to withdraw (from a date, why); the manager approves it (as above) or sends it back.
  - The claim carries each duty's letter, so the Travel Desk opens it from the claim.
  - A duty assigned or approved is mailed: to the engineers, copies to the one who approved, each one's reporting
    manager, the Travel Desk, their cost centre's coordinator and the Mail copies ticked for deputation; the letter
    attached. People assigned together share one mail (batch).
*/
alter table public.te_duties add column if not exists batch uuid, add column if not exists mailed_at timestamptz,
  add column if not exists mail_error text, add column if not exists wd_from date, add column if not exists wd_note text,
  add column if not exists wd_at timestamptz, add column if not exists wd_back text;
update public.te_duties set mailed_at = now() where mailed_at is null;

-- The assign: one batch for the people assigned together.
do $$
declare f text;
begin
  f := pg_get_functiondef('public.te_duty_assign(uuid[], text, text, date, date, numeric, text, text, float8, float8)'::regprocedure);
  if position('n int := 0;' in f) = 0 or position('status, assigned_by, decided_by, decided_at)' in f) = 0 then raise exception 'te_duty_assign changed'; end if;
  f := replace(f, 'n int := 0;', 'n int := 0; b uuid := gen_random_uuid();');
  f := replace(f, 'status, assigned_by, decided_by, decided_at)', 'status, assigned_by, decided_by, decided_at, batch)');
  f := replace(f, $q$'approved', me, me, now())$q$, $q$'approved', me, me, now(), b)$q$);
  execute f;
end $$;

/* Ends an approved duty from a date: before it kept, from its first day cancelled. */
create or replace function public.te_duty_end(v te_duties, p_from date, p_why text, p_by uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if p_from is null then raise exception 'Choose the date it ends from'; end if;
  if p_from > v.to_day then raise exception 'The duty ends on % already', to_char(v.to_day, 'FMDD Mon'); end if;
  if exists (select 1 from te_days d join te_claims c on c.id = d.claim_id where c.employee_id = v.employee_id and d.da_kind = 'duty'
             and d.day between greatest(p_from, v.from_day) and v.to_day) then
    raise exception 'Days from % are already claimed with the duty DA — remove them from the claim first', to_char(greatest(p_from, v.from_day), 'FMDD Mon');
  end if;
  if p_from <= v.from_day then
    update te_duties set status = 'cancelled', note = p_why, decided_by = p_by, decided_at = now(), wd_from = null, wd_at = null where id = v.id;
  else
    update te_duties set to_day = p_from - 1, note = p_why, wd_from = null, wd_at = null where id = v.id;
  end if;
  perform te_dep_tell(v.employee_id, 'Special duty withdrawn · ' || v.name,
    case when p_from <= v.from_day then 'Withdrawn' else 'Ends on ' || to_char(p_from - 1, 'FMDD Mon') end || ' · ' || p_why, '/travel/profile?tab=duty', p_by);
  return case when p_from <= v.from_day then 'cancelled' else 'ended' end;
end $$;

/* The engineer asks to withdraw from a date. */
create or replace function public.te_duty_ask_withdraw(p_id uuid, p_from date, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare v te_duties; e employees; why text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v from te_duties where id = p_id;
  if v.id is null or v.employee_id <> current_employee_id() then raise exception 'That special duty is not yours'; end if;
  if v.status <> 'approved' then raise exception 'Only an approved special duty can be withdrawn'; end if;
  if v.wd_at is not null then raise exception 'Your withdraw request is already with the manager'; end if;
  if p_from is null then raise exception 'Choose the date to withdraw from'; end if;
  if p_from > v.to_day then raise exception 'The duty ends on % already', to_char(v.to_day, 'FMDD Mon'); end if;
  if why is null or length(why) < 3 then raise exception 'Write why'; end if;
  update te_duties set wd_from = greatest(p_from, from_day), wd_note = why, wd_at = now(), wd_back = null where id = p_id;
  select * into e from employees where id = v.employee_id;
  perform te_dep_tell(e.reporting_manager_id, split_part(e.full_name, ' ', 1) || ' asks to withdraw · ' || v.name,
    'From ' || to_char(greatest(p_from, v.from_day), 'FMDD Mon') || ' · ' || why, '/travel/approvals?view=duty', v.employee_id);
end $$;

drop function if exists public.te_duty_decide(uuid, text, text);
/* The manager: approve / return a request; withdraw an approved duty (from a date); approve / return a withdraw request. */
create or replace function public.te_duty_decide(p_id uuid, p_action text, p_note text, p_from date default null)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := current_employee_id(); v te_duties; e employees; why text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v from te_duties where id = p_id;
  if v.id is null then raise exception 'That special duty is not there any more'; end if;
  if v.employee_id = me then raise exception 'Your own special duty is decided by your manager'; end if;
  select * into e from employees where id = v.employee_id;
  if not (e.reporting_manager_id = me or is_in_my_downline(v.employee_id) or te_is_admin()) then raise exception 'It is not in your team'; end if;
  if p_action = 'withdraw' then
    if v.status <> 'approved' then raise exception 'Only an approved special duty can be withdrawn'; end if;
    if why is null or length(why) < 3 then raise exception 'Write why it is withdrawn'; end if;
    return te_duty_end(v, coalesce(p_from, v.from_day), why, me);
  end if;
  if p_action in ('wd_approve', 'wd_return') then
    if v.status <> 'approved' or v.wd_at is null then raise exception 'No withdraw request is waiting'; end if;
    if p_action = 'wd_approve' then return te_duty_end(v, v.wd_from, v.wd_note, me); end if;
    if why is null or length(why) < 3 then raise exception 'Write why it is going back'; end if;
    update te_duties set wd_back = why, wd_from = null, wd_at = null where id = p_id;
    perform te_dep_tell(v.employee_id, 'Withdraw sent back · ' || v.name, why, '/travel/profile?tab=duty', me);
    return 'kept';
  end if;
  if v.status <> 'with_manager' then raise exception 'It is not waiting for approval'; end if;
  if p_action = 'return' then
    if why is null or length(why) < 3 then raise exception 'Write why it is going back'; end if;
    update te_duties set status = 'returned', decided_by = me, decided_at = now(), note = why where id = p_id;
    perform te_dep_tell(v.employee_id, 'Special duty sent back · ' || v.name, why, '/travel/profile?tab=duty', me);
    return 'returned';
  end if;
  perform te_duty_check(v.employee_id, v.name, v.place, v.from_day, v.to_day, v.da, v.id);
  update te_duties set status = 'approved', decided_by = me, decided_at = now(), note = why, mailed_at = null where id = p_id;
  perform te_dep_tell(v.employee_id, 'Special duty approved · ' || v.name,
    te_dep_range(v.from_day, v.to_day) || ' · DA ₹' || to_char(v.da, 'FM99,990') || ' a day', '/travel/profile?tab=duty', me);
  return 'approved';
end $$;
revoke all on function public.te_duty_decide(uuid, text, text, date) from public, anon;
grant execute on function public.te_duty_decide(uuid, text, text, date) to authenticated;
revoke all on function public.te_duty_ask_withdraw(uuid, date, text) from public, anon;
grant execute on function public.te_duty_ask_withdraw(uuid, date, text) to authenticated;
revoke all on function public.te_duty_end(te_duties, date, text, uuid) from public, anon, authenticated;

-- A withdraw request waits on the manager too.
create or replace function public.te_duty_inbox() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(x.card || jsonb_build_object('waiting', x.waiting) order by x.waiting desc, x.created_at desc) from (
      select v.created_at, te_duty_card(v) as card,
        ((v.status = 'with_manager' or (v.status = 'approved' and v.wd_at is not null)) and e.reporting_manager_id = current_employee_id()) as waiting
      from te_duties v join employees e on e.id = v.employee_id
      where v.employee_id <> current_employee_id() and v.status <> 'withdrawn'
        and (te_is_admin() or e.reporting_manager_id = current_employee_id() or is_in_my_downline(v.employee_id))
      order by v.created_at desc limit 300) x), '[]'),
    'team', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'ecode', e.ecode) order by e.full_name)
      from employees e where e.is_active and e.id <> current_employee_id() and is_in_my_downline(e.id)
        and exists (select 1 from employee_modules em where em.employee_id = e.id and em.module_code = 'travel')), '[]'))
$$;

-- The claim's duties carry the letter and who approved.
do $$
declare f text; a1 text := $q$jsonb_build_object('name', x.name, 'place', x.place, 'from_day', x.from_day, 'to_day', x.to_day, 'da', x.da)$q$;
begin
  f := pg_get_functiondef((select p.oid from pg_proc p where proname = 'te_claim' and pronargs = 1));
  if position(a1 in f) = 0 then raise exception 'te_claim changed'; end if;
  f := replace(f, a1, $q$jsonb_build_object('name', x.name, 'place', x.place, 'from_day', x.from_day, 'to_day', x.to_day, 'da', x.da,
        'letter_path', x.letter_path, 'letter_name', x.letter_name, 'by', (select full_name from employees where id = coalesce(x.assigned_by, x.decided_by)))$q$);
  execute f;
end $$;

/* The mail: a batch (or one approval) at a time, claimed so each goes once. */
create or replace function public.te_duty_mail_claim(p_limit integer default 10)
returns table (id uuid, ids uuid[], name text, place text, from_day date, to_day date, da numeric, letter_path text, letter_name text,
               assigned boolean, by_name text, by_email text, people jsonb, desk_emails text[], copy_emails text[])
language sql security definer set search_path = public as $$
  with c as (
    select v.id, coalesce(v.batch, v.id) as g from te_duties v where v.status = 'approved' and v.mailed_at is null
    order by v.decided_at limit greatest(1, least(coalesce(p_limit, 10), 50)) * 20
    for update skip locked
  ), u as (
    update te_duties v set mailed_at = now() from c where v.id = c.id returning v.*, c.g
  )
  select (array_agg(u.id))[1], array_agg(u.id), min(u.name), min(u.place), min(u.from_day), max(u.to_day), max(u.da), min(u.letter_path), min(u.letter_name),
    bool_or(u.assigned_by is not null), min(b.full_name), min(nullif(btrim(b.work_email), '')),
    jsonb_agg(jsonb_build_object('name', e.full_name, 'ecode', e.ecode, 'email', nullif(btrim(e.work_email), ''),
      'manager_name', m.full_name, 'manager_email', nullif(btrim(m.work_email), ''),
      'coord_email', (select nullif(btrim(k.work_email), '') from te_cost_centre_coordinators cc join employees k on k.id = cc.coordinator_id
                      where lower(cc.cost_centre) = lower(btrim(e.function_name)) and cc.coordinator_id <> e.id limit 1)) order by e.full_name),
    (select coalesce(array_agg(nullif(btrim(x.work_email), '')) filter (where nullif(btrim(x.work_email), '') is not null), '{}')
       from user_roles r join employees x on x.id = r.employee_id where r.role = 'travel_desk' and x.is_active),
    te_mail_copy_emails('deputation')
  from u join employees e on e.id = u.employee_id left join employees m on m.id = e.reporting_manager_id
  left join employees b on b.id = coalesce(u.assigned_by, u.decided_by)
  group by u.g
$$;
create or replace function public.te_duty_mail_failed(p_ids uuid[], p_error text)
returns void language sql security definer set search_path = public as $$
  update te_duties set mail_error = left(p_error, 500) where id = any(p_ids)
$$;
revoke all on function public.te_duty_mail_claim(integer) from public, anon, authenticated;
revoke all on function public.te_duty_mail_failed(uuid[], text) from public, anon, authenticated;
grant execute on function public.te_duty_mail_claim(integer), public.te_duty_mail_failed(uuid[], text) to service_role;
