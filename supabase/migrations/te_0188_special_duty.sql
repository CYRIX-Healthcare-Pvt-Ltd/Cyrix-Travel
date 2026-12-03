/*
  te_0188 · Special duty (the user, 3 Dec 2026): an engineer put on a duty such as Sabarimala's peak season, where
  management gives its own DA (₹1,000 a day) and the day may start and end at the same place. Like a deputation: the
  engineer asks in My profile (name, place, from, to, DA a day, the approval letter) and the reporting manager approves
  or sends it back; or the manager assigns it to people of their team, approved at once. A day inside an approved duty
  takes da_kind 'duty' and the duty's own DA.
*/
alter table public.te_days drop constraint if exists te_days_da_kind_check;
alter table public.te_days add constraint te_days_da_kind_check check (da_kind in ('none', 'in_district', 'out_district', 'out_state',
  'out_state_stay', 'deputation', 'aurum_actual', 'aurum_per_diem', 'aurum_per_diem_lodging', 'aurum_per_diem_board', 'duty'));
alter table public.te_days drop constraint if exists te_days_da_auto_check;
alter table public.te_days add constraint te_days_da_auto_check
  check (da_auto in ('none', 'in_district', 'out_district', 'out_state', 'out_state_stay', 'deputation', 'duty'));

create table if not exists public.te_duties (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  name text not null,
  place text not null,
  from_day date not null,
  to_day date not null,
  da numeric not null check (da >= 0 and da <= 10000),
  letter_path text, letter_name text,
  status text not null default 'with_manager' check (status in ('with_manager', 'approved', 'returned', 'withdrawn', 'cancelled')),
  assigned_by uuid references public.employees(id),
  decided_by uuid references public.employees(id), decided_at timestamptz, note text,
  created_at timestamptz not null default now(),
  check (to_day >= from_day)
);
create index if not exists te_duties_employee on public.te_duties (employee_id, from_day);
alter table public.te_duties enable row level security;

-- A manager's letter, in their own folder, is seen by the person it was assigned to.
drop policy if exists te_letters_select on storage.objects;
create policy te_letters_select on storage.objects for select to authenticated
  using (bucket_id = 'te-letters' and (public.te_dep_can_see(((storage.foldername(name))[1])::uuid)
    or exists (select 1 from public.te_duties d where d.letter_path = name and d.employee_id = public.current_employee_id())));
drop policy if exists te_letters_delete on storage.objects;
create policy te_letters_delete on storage.objects for delete to authenticated
  using (bucket_id = 'te-letters' and (storage.foldername(name))[1] = public.current_employee_id()::text
         and not exists (select 1 from public.te_deputations d where d.letter_path = name)
         and not exists (select 1 from public.te_duties d where d.letter_path = name));

create or replace function public.te_duty_on(p_employee uuid, p_day date) returns public.te_duties
language sql stable security definer set search_path = public as $$
  select * from te_duties where employee_id = p_employee and status = 'approved' and p_day between from_day and to_day order by from_day limit 1
$$;

create or replace function public.te_duty_check(p_employee uuid, p_name text, p_place text, p_from date, p_to date, p_da numeric, p_skip uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare clash record; who text := (select split_part(full_name, ' ', 1) from employees where id = p_employee);
begin
  if length(btrim(coalesce(p_name, ''))) < 3 then raise exception 'Enter the duty name'; end if;
  if length(btrim(coalesce(p_place, ''))) < 2 then raise exception 'Enter the place'; end if;
  if p_from is null or p_to is null then raise exception 'Choose the from and to dates'; end if;
  if p_to < p_from then raise exception 'The to date is before the from date'; end if;
  if p_to - p_from > 366 then raise exception 'A special duty is up to a year'; end if;
  if p_da is null or p_da <= 0 then raise exception 'Enter the DA a day'; end if;
  if p_da > 10000 then raise exception 'The DA a day is up to ₹10,000'; end if;
  select name, from_day, to_day into clash from te_duties where employee_id = p_employee and status in ('approved', 'with_manager')
    and id is distinct from p_skip and from_day <= p_to and to_day >= p_from limit 1;
  if found then raise exception '% already has % (%)', who, clash.name, te_dep_range(clash.from_day, clash.to_day); end if;
  select state as name, from_day, to_day into clash from te_deputations where employee_id = p_employee and status = 'approved'
    and from_day <= p_to and to_day >= p_from limit 1;
  if found then raise exception '% is on deputation in % (%)', who, clash.name, te_dep_range(clash.from_day, clash.to_day); end if;
end $$;

/* The engineer asks; it goes to the reporting manager. */
create or replace function public.te_duty_request(p_name text, p_place text, p_from date, p_to date, p_da numeric, p_path text, p_letter text)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := current_employee_id(); e employees; v te_duties;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into e from employees where id = me;
  if e.reporting_manager_id is null then raise exception 'You have no reporting manager to approve it'; end if;
  perform te_duty_check(me, p_name, p_place, p_from, p_to, p_da, null);
  if coalesce(p_path, '') not like me::text || '/%' then raise exception 'Upload the approval letter'; end if;
  insert into te_duties (employee_id, name, place, from_day, to_day, da, letter_path, letter_name)
  values (me, btrim(p_name), btrim(p_place), p_from, p_to, round(p_da), p_path, nullif(btrim(coalesce(p_letter, '')), ''))
  returning * into v;
  perform te_dep_tell(e.reporting_manager_id, 'Special duty from ' || split_part(e.full_name, ' ', 1) || ' · ' || v.name,
    v.place || ' · ' || te_dep_range(v.from_day, v.to_day) || ' · ₹' || to_char(v.da, 'FM99,990') || ' a day', '/travel/approvals?view=duty', me);
  return v.id;
end $$;

/* The manager assigns it to people of their team: approved at once, each told. */
create or replace function public.te_duty_assign(p_people uuid[], p_name text, p_place text, p_from date, p_to date, p_da numeric, p_path text, p_letter text)
returns int language plpgsql security definer set search_path = public as $$
declare me uuid := current_employee_id(); p uuid; v te_duties; n int := 0; mine text := (select full_name from employees where id = me);
begin
  if me is null then raise exception 'Sign in first'; end if;
  if coalesce(array_length(p_people, 1), 0) = 0 then raise exception 'Choose the people'; end if;
  if coalesce(p_path, '') not like me::text || '/%' then raise exception 'Upload the approval letter'; end if;
  foreach p in array p_people loop
    if p = me then raise exception 'Your own special duty is asked of your manager'; end if;
    if not (is_in_my_downline(p) or te_is_admin()) then
      raise exception '% is not in your team', coalesce((select full_name from employees where id = p), 'That person');
    end if;
    perform te_duty_check(p, p_name, p_place, p_from, p_to, p_da, null);
  end loop;
  foreach p in array p_people loop
    insert into te_duties (employee_id, name, place, from_day, to_day, da, letter_path, letter_name, status, assigned_by, decided_by, decided_at)
    values (p, btrim(p_name), btrim(p_place), p_from, p_to, round(p_da), p_path, nullif(btrim(coalesce(p_letter, '')), ''), 'approved', me, me, now())
    returning * into v;
    perform te_dep_tell(p, split_part(mine, ' ', 1) || ' assigned you ' || v.name,
      v.place || ' · ' || te_dep_range(v.from_day, v.to_day) || ' · DA ₹' || to_char(v.da, 'FM99,990') || ' a day', '/travel/profile?tab=duty', me);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.te_duty_withdraw(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v te_duties;
begin
  select * into v from te_duties where id = p_id;
  if v.id is null or v.employee_id <> current_employee_id() then raise exception 'That special duty is not yours'; end if;
  if v.status <> 'with_manager' then raise exception 'Only a request still with the manager can be withdrawn'; end if;
  update te_duties set status = 'withdrawn', decided_at = now() where id = p_id;
end $$;

/* The manager approves or sends back an engineer's request; or cancels one approved (asks why). */
create or replace function public.te_duty_decide(p_id uuid, p_action text, p_note text)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := current_employee_id(); v te_duties; e employees; why text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v from te_duties where id = p_id;
  if v.id is null then raise exception 'That special duty is not there any more'; end if;
  if v.employee_id = me then raise exception 'Your own special duty is approved by your manager'; end if;
  select * into e from employees where id = v.employee_id;
  if not (e.reporting_manager_id = me or is_in_my_downline(v.employee_id) or te_is_admin()) then raise exception 'It is not in your team'; end if;
  if p_action = 'cancel' then
    if v.status <> 'approved' then raise exception 'Only an approved special duty can be cancelled'; end if;
    if why is null or length(why) < 3 then raise exception 'Write why it is cancelled'; end if;
    if exists (select 1 from te_days d join te_claims c on c.id = d.claim_id where c.employee_id = v.employee_id and d.da_kind = 'duty'
               and d.day between v.from_day and v.to_day) then
      raise exception 'Days of it are already claimed with its DA';
    end if;
    update te_duties set status = 'cancelled', decided_by = me, decided_at = now(), note = why where id = p_id;
    perform te_dep_tell(v.employee_id, 'Special duty cancelled · ' || v.name, why, '/travel/profile?tab=duty', me);
    return 'cancelled';
  end if;
  if v.status <> 'with_manager' then raise exception 'It is not waiting for approval'; end if;
  if p_action = 'return' then
    if why is null or length(why) < 3 then raise exception 'Write why it is going back'; end if;
    update te_duties set status = 'returned', decided_by = me, decided_at = now(), note = why where id = p_id;
    perform te_dep_tell(v.employee_id, 'Special duty sent back · ' || v.name, why, '/travel/profile?tab=duty', me);
    return 'returned';
  end if;
  perform te_duty_check(v.employee_id, v.name, v.place, v.from_day, v.to_day, v.da, v.id);
  update te_duties set status = 'approved', decided_by = me, decided_at = now(), note = why where id = p_id;
  perform te_dep_tell(v.employee_id, 'Special duty approved · ' || v.name,
    te_dep_range(v.from_day, v.to_day) || ' · DA ₹' || to_char(v.da, 'FM99,990') || ' a day', '/travel/profile?tab=duty', me);
  return 'approved';
end $$;

create or replace function public.te_duty_card(v te_duties) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(v) || jsonb_build_object('who', e.full_name, 'ecode', e.ecode,
    'assigned_name', a.full_name, 'decided_name', d.full_name, 'decided_ecode', d.ecode)
  from employees e left join employees a on a.id = v.assigned_by left join employees d on d.id = v.decided_by where e.id = v.employee_id
$$;

create or replace function public.te_my_duties() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(te_duty_card(v) order by v.from_day desc) from te_duties v where v.employee_id = current_employee_id()), '[]'),
    'manager', (select x.full_name from employees e join employees x on x.id = e.reporting_manager_id where e.id = current_employee_id()))
$$;

/* What a manager sees: their team's duties, waiting first; and who they may assign. */
create or replace function public.te_duty_inbox() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(x.card || jsonb_build_object('waiting', x.waiting) order by x.waiting desc, x.created_at desc) from (
      select v.created_at, te_duty_card(v) as card, (v.status = 'with_manager' and e.reporting_manager_id = current_employee_id()) as waiting
      from te_duties v join employees e on e.id = v.employee_id
      where v.employee_id <> current_employee_id() and v.status <> 'withdrawn'
        and (te_is_admin() or e.reporting_manager_id = current_employee_id() or is_in_my_downline(v.employee_id))
      order by v.created_at desc limit 300) x), '[]'),
    'team', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'ecode', e.ecode) order by e.full_name)
      from employees e where e.is_active and e.id <> current_employee_id() and is_in_my_downline(e.id)
        and exists (select 1 from employee_modules em where em.employee_id = e.id and em.module_code = 'travel')), '[]'))
$$;

do $$
declare f text;
begin
  foreach f in array array['te_duty_on(uuid, date)', 'te_duty_check(uuid, text, text, date, date, numeric, uuid)',
    'te_duty_request(text, text, date, date, numeric, text, text)', 'te_duty_assign(uuid[], text, text, date, date, numeric, text, text)',
    'te_duty_withdraw(uuid)', 'te_duty_decide(uuid, text, text)', 'te_duty_card(te_duties)', 'te_my_duties()', 'te_duty_inbox()'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- The day's save: 'duty' only inside an approved duty, and its DA is the duty's own (an office purpose still gives none).
do $$
declare f text;
  a1 text := $q$  if p_day->>'da_kind' = 'deputation' and te_dep_on(c.employee_id, (p_day->>'day')::date) is null then$q$;
  a2 text := $q$te_da(c.grade, coalesce(p_day->>'da_kind', 'none'), p_day->>'purpose', c.designation),$q$;
begin
  f := pg_get_functiondef('public.te_save_day(uuid, jsonb)'::regprocedure);
  if position(a1 in f) = 0 or position(a2 in f) = 0 then raise exception 'te_save_day changed'; end if;
  f := replace(f, a1, $q$  if p_day->>'da_kind' = 'duty' and (te_duty_on(c.employee_id, (p_day->>'day')::date)).id is null then
    raise exception '% is not in an approved special duty — choose another DA', to_char((p_day->>'day')::date, 'FMDD Mon');
  end if;
$q$ || a1);
  f := replace(f, a2, $q$case when p_day->>'da_kind' = 'duty' then case when exists (select 1 from te_purposes where label = p_day->>'purpose' and not gives_da) then 0
      else (te_duty_on(c.employee_id, (p_day->>'day')::date)).da end
    else te_da(c.grade, coalesce(p_day->>'da_kind', 'none'), p_day->>'purpose', c.designation) end,$q$);
  execute f;
end $$;

-- The claim carries the approved duties over its month.
do $$
declare f text; a1 text := $q$'policy', (select jsonb_object_agg(key, value) from te_policy),$q$;
begin
  f := pg_get_functiondef((select p.oid from pg_proc p where proname = 'te_claim' and pronargs = 1));
  if position(a1 in f) = 0 then raise exception 'te_claim changed'; end if;
  f := replace(f, a1, $q$'duties', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'place', x.place, 'from_day', x.from_day, 'to_day', x.to_day, 'da', x.da) order by x.from_day)
      from te_duties x where x.employee_id = c.employee_id and x.status = 'approved'
        and x.from_day < (c.month + interval '1 month')::date and x.to_day >= c.month), '[]'),
    $q$ || a1);
  execute f;
end $$;

-- A claim with special-duty days is named by the duty first ("Sabarimala duty"), then its other places (the user, 3 Dec).
create or replace function public.te_claim_places(p_claim uuid) returns text[]
language sql stable security definer set search_path to 'public' as $function$
  select coalesce(array_agg(p order by grp, first), '{}') from (
    select t.name as p, 0 as grp, min(d.day) as first
    from te_days d join te_claims c on c.id = d.claim_id
    join te_duties t on t.employee_id = c.employee_id and t.status = 'approved' and d.day between t.from_day and t.to_day
    where d.claim_id = p_claim and d.da_kind = 'duty' group by t.name
    union all
    select trim(p), 1, min(d.day)
    from te_days d, unnest(string_to_array(coalesce(d.place, ''), ' · ')) p
    where d.claim_id = p_claim and trim(p) <> '' and d.da_kind <> 'duty'
    group by trim(p)
  ) x
$function$;
