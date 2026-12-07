-- te_0200 · Ask at the photo (the user, 7 Dec: "A is good"; test logins first). After a visit photo is saved: how he came
-- and why he is there, and a service call's ticket IDs, kept with the photo. At End my day the same for the ride home,
-- kept with the day's end. Fill rides from photos then fills each ride's mode, purpose, fare and tickets from them.
-- Nothing here is a claim: the claim's rules are unchanged, and everything stays editable on the day.
alter table public.te_visit_photos add column if not exists answer jsonb;
alter table public.te_day_ends add column if not exists answer jsonb;

-- An answer checked: a known mode, an active purpose, a fare of 0 or more, up to 10 ticket IDs.
create or replace function public.te_answer_clean(p jsonb) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare m text := nullif(btrim(coalesce(p->>'mode', '')), ''); pu text := nullif(btrim(coalesce(p->>'purpose', '')), '');
        fare numeric; t jsonb := '[]'; x text;
begin
  if m is null or m not in ('bike', 'car', 'bus', 'train', 'metro', 'auto', 'taxi', 'taxi_bike', 'flight', 'walk', 'with') then
    raise exception 'Choose how you came';
  end if;
  if pu is null or not exists (select 1 from te_purposes where label = pu and is_active) then raise exception 'Choose why you are here'; end if;
  if jsonb_typeof(p->'fare') = 'number' then
    fare := (p->>'fare')::numeric;
    if fare < 0 or fare > 200000 then raise exception 'Check the fare'; end if;
  end if;
  if jsonb_typeof(p->'tickets') = 'array' then
    for x in select btrim(v) from jsonb_array_elements_text(p->'tickets') v loop
      if x = '' then continue; end if;
      if length(x) > 40 then raise exception 'Check the ticket ID'; end if;
      t := t || to_jsonb(x);
    end loop;
    if jsonb_array_length(t) > 10 then raise exception 'Up to 10 tickets'; end if;
  end if;
  return jsonb_build_object('mode', m, 'purpose', pu, 'fare', fare, 'tickets', t, 'at', now());
end $f$;
revoke all on function public.te_answer_clean(jsonb) from public, anon, authenticated;

-- A photo's answer, by its file (a photo kept for a signal has no id yet).
create or replace function public.te_photo_answer(p_path text, p_answer jsonb) returns uuid
language plpgsql security definer set search_path to 'public' as $f$
declare me uuid := current_employee_id(); pid uuid;
begin
  if me is null then raise exception 'Sign in again'; end if;
  update te_visit_photos set answer = te_answer_clean(p_answer)
   where employee_id = me and path = p_path and removed_at is null
  returning id into pid;
  if pid is null then raise exception 'That photo is not saved yet'; end if;
  return pid;
end $f$;
revoke all on function public.te_photo_answer(text, jsonb) from public, anon;
grant execute on function public.te_photo_answer(text, jsonb) to authenticated;

-- The ride that ended the day.
create or replace function public.te_day_end_answer(p_day date, p_answer jsonb) returns void
language plpgsql security definer set search_path to 'public' as $f$
declare me uuid := current_employee_id();
begin
  if me is null then raise exception 'Sign in again'; end if;
  update te_day_ends set answer = te_answer_clean(p_answer) where employee_id = me and day = p_day;
  if not found then raise exception '% is not ended yet', to_char(p_day, 'FMDD Mon'); end if;
end $f$;
revoke all on function public.te_day_end_answer(date, jsonb) from public, anon;
grant execute on function public.te_day_end_answer(date, jsonb) to authenticated;

-- A day's answers, for Fill rides from photos: each photo's by its id, and the day end's.
create or replace function public.te_day_answers(p_day date) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select jsonb_build_object(
    'photos', coalesce((select jsonb_object_agg(v.id, v.answer) from te_visit_photos v
                         where v.employee_id = current_employee_id() and v.day = p_day and v.answer is not null), '{}'),
    'end', (select e.answer from te_day_ends e where e.employee_id = current_employee_id() and e.day = p_day))
$f$;
revoke all on function public.te_day_answers(date) from public, anon;
grant execute on function public.te_day_answers(date) to authenticated;

-- What the questions offer: the active purposes, those that ask for a ticket ID, and the person's call centre (its
-- ticket IDs are typed as numbers: AP, PMPT_ put in front by it).
create or replace function public.te_ask_setup() returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select jsonb_build_object(
    'purposes', (select coalesce(jsonb_agg(label order by sort, label), '[]') from te_purposes where is_active),
    'tickets', (select coalesce(jsonb_agg(label), '[]') from te_purposes where is_active and needs_ticket),
    'project', (select coalesce(nullif(btrim(coalesce(e.function_name, '')), ''),
                  (select project from te_claims where employee_id = e.id and nullif(btrim(project), '') is not null order by updated_at desc limit 1))
                from employees e where e.id = current_employee_id()))
$f$;
revoke all on function public.te_ask_setup() from public, anon;
grant execute on function public.te_ask_setup() to authenticated;

-- The Visit photos page: each photo and day end with its answer.
create or replace function public.te_my_photos(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'day', v.day, 'shot_at', v.shot_at, 'taken_at', v.taken_at, 'lat', v.lat, 'lng', v.lng,
    'accuracy', v.accuracy, 'place', v.place, 'path', case when v.removed_at is null then v.path end, 'on', te_photo_on(v.id), 'answer', v.answer) order by v.shot_at desc), '[]')
  from te_visit_photos v where v.employee_id = current_employee_id() and v.day between p_from and p_to
$f$;

create or replace function public.te_my_ends(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('day', e.day, 'at', e.at, 'lat', e.lat, 'lng', e.lng, 'place', e.place,
      'home_m', (select round(te_m(h.lat, h.lng, e.lat, e.lng)) from travel_homes h where h.employee_id = e.employee_id), 'home_limit', te_home_limit_m(),
      'answer', e.answer) order by e.day desc), '[]')
  from te_day_ends e where e.employee_id = current_employee_id() and e.day between p_from and p_to
$f$;
