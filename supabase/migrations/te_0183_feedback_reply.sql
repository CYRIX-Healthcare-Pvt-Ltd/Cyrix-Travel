/*
  te_0183 — SW Admin replies to a feedback (the user, 3 Dec: "can we have reply option?"). One reply; sending it marks
  the feedback Done, and the person gets a bell "Reply to your feedback" that opens Travel's feedback popup.
*/
alter table public.te_feedback add column if not exists reply text, add column if not exists reply_at timestamptz,
  add column if not exists reply_by uuid references employees(id);

drop function if exists public.te_feedback_list();
create function public.te_feedback_list()
returns table (id uuid, ecode text, name text, function_name text, page text, note text, audio_path text, seconds int,
               device text, status text, created_at timestamptz, done_at timestamptz, done_by text,
               reply text, reply_at timestamptz, reply_by text)
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not is_sw_admin() then raise exception 'Only SW Admin'; end if;
  return query
  select f.id, e.ecode, e.full_name, e.function_name, f.page, f.note, f.audio_path, f.seconds, f.device, f.status,
         f.created_at, f.done_at, d.full_name || ' (' || d.ecode || ')',
         f.reply, f.reply_at, r.full_name || ' (' || r.ecode || ')'
    from te_feedback f join employees e on e.id = f.employee_id left join employees d on d.id = f.done_by
    left join employees r on r.id = f.reply_by
   order by f.created_at desc;
end $f$;
revoke all on function public.te_feedback_list() from public, anon;
grant execute on function public.te_feedback_list() to authenticated;

create or replace function public.te_feedback_reply(p_id uuid, p_reply text)
returns void language plpgsql security definer set search_path to 'public' as $f$
declare f te_feedback; me uuid := current_employee_id(); mid uuid; txt text := nullif(left(btrim(p_reply), 1000), '');
begin
  if not is_sw_admin() then raise exception 'Only SW Admin'; end if;
  if txt is null then raise exception 'Type a reply first'; end if;
  select * into f from te_feedback where id = p_id for update;
  if not found then raise exception 'That feedback is gone'; end if;
  if f.reply is not null then raise exception 'Already replied'; end if;
  update te_feedback set reply = txt, reply_at = now(), reply_by = me, status = 'done',
         seen_at = coalesce(seen_at, now()), done_at = coalesce(done_at, now()), done_by = coalesce(done_by, me)
   where id = p_id;
  insert into push_messages (kind, title, body, url, target, sent_by, dedupe_key)
  values ('travel', 'Reply to your feedback', left(txt, 180), '/travel/?feedback=1',
          jsonb_build_object('kind', 'travel_feedback', 'feedback', f.id), me, 'te-feedback-reply:' || f.id)
  on conflict (dedupe_key) do nothing
  returning id into mid;
  if mid is not null then
    insert into push_inbox (message_id, employee_id) values (mid, f.employee_id);
    update push_messages set people = 1 where id = mid;
    perform push_call('queued');
  end if;
end $f$;
revoke all on function public.te_feedback_reply(uuid, text) from public, anon;
grant execute on function public.te_feedback_reply(uuid, text) to authenticated;

-- A red count on the mic until the person opens the popup (the user, 3 Dec).
alter table public.te_feedback add column if not exists reply_read_at timestamptz;
create or replace function public.te_feedback_read()
returns void language sql security definer set search_path to 'public' as $f$
  update te_feedback set reply_read_at = now()
   where employee_id = current_employee_id() and reply is not null and reply_read_at is null;
$f$;
revoke all on function public.te_feedback_read() from public, anon;
grant execute on function public.te_feedback_read() to authenticated;
