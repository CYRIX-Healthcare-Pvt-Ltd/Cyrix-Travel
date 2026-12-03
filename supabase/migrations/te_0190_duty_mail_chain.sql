-- te_0190: the special duty mail copies every manager in line, from the engineer up to whoever assigned it (the user, 3 Dec).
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
      -- Every manager in line from the engineer up to the one who assigned or approved it (the user, 3 Dec).
      'chain_emails', (with recursive up(id, mgr, depth) as (
          select e.id, e.reporting_manager_id, 1
          union all
          select x.id, x.reporting_manager_id, up.depth + 1 from up join employees x on x.id = up.mgr
          where up.mgr is not null and up.id is distinct from coalesce(u.assigned_by, u.decided_by) and up.depth < 12)
        select coalesce(jsonb_agg(nullif(btrim(k.work_email), '')) filter (where nullif(btrim(k.work_email), '') is not null), '[]')
        from up join employees k on k.id = up.mgr
        where up.id is distinct from coalesce(u.assigned_by, u.decided_by) and exists (select 1 from up z where z.mgr = coalesce(u.assigned_by, u.decided_by))),
      'coord_email', (select nullif(btrim(k.work_email), '') from te_cost_centre_coordinators cc join employees k on k.id = cc.coordinator_id
                      where lower(cc.cost_centre) = lower(btrim(e.function_name)) and cc.coordinator_id <> e.id limit 1)) order by e.full_name),
    (select coalesce(array_agg(nullif(btrim(x.work_email), '')) filter (where nullif(btrim(x.work_email), '') is not null), '{}')
       from user_roles r join employees x on x.id = r.employee_id where r.role = 'travel_desk' and x.is_active),
    te_mail_copy_emails('deputation')
  from u join employees e on e.id = u.employee_id left join employees m on m.id = e.reporting_manager_id
  left join employees b on b.id = coalesce(u.assigned_by, u.decided_by)
  group by u.g
$$;
