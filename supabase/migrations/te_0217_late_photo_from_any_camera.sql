/*
  te_0217 (the user, 17 Dec, E1997 Adith P K): a Visit photos page left open from the evening kept today's camera after
  midnight; its photo counted for the new day, not started, and was refused, so he ended 16 Dec first. Now such a photo
  goes to the day before while that day is open and today is not started (te_late_day), as from the day before's camera.
*/
CREATE OR REPLACE FUNCTION public.te_photo_add(p_path text, p_lat double precision, p_lng double precision, p_acc real, p_shot_at timestamp with time zone, p_place text, p_sha256 text, p_device_id text DEFAULT NULL::text, p_device text DEFAULT NULL::text, p_day date DEFAULT NULL::date, p_sent_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := current_employee_id(); v te_visit_photos; off_s integer; shot timestamptz := p_shot_at;
begin
  if me is null then raise exception 'Sign in again'; end if;
  if not coalesce((te_pol('visit_photos'))::text::boolean, false) then raise exception 'Visit photos are switched off'; end if;
  if split_part(p_path, '/', 1) <> me::text then raise exception 'Not your folder'; end if;
  -- A phone or tablet only (te_0147).
  if p_device ~* '^(windows|mac|linux|chrome ?os|chromium)' and not te_is_test(me) then
    raise exception 'Visit photos are taken on a phone. Open Cyra on your phone';
  end if;
  -- A close fix only, as Start my day (te_0139).
  if p_acc is null or p_acc > 500 then
    raise exception 'Your location is not exact enough (± % m). Take the photo again', coalesce(round(p_acc)::text, '?');
  end if;
  -- The phone's clock against ours (te_0147).
  if p_sent_at is not null and abs(extract(epoch from (now() - p_sent_at))) > 300 then
    if p_sent_at - p_shot_at <= interval '10 minutes' then
      raise exception 'Your phone''s date or time is wrong. Set it to automatic, then take the photo again';
    end if;
    off_s := round(extract(epoch from (now() - p_sent_at)));
    shot := p_shot_at + make_interval(secs => off_s);
  end if;
  if shot > now() + interval '5 minutes' then raise exception 'The phone''s clock is ahead. Set the right time, then take the photo again'; end if;
  if shot < now() - interval '2 days' then raise exception 'This photo is too old to add'; end if;
  if p_sha256 is not null and exists (select 1 from te_visit_photos where employee_id = me and sha256 = p_sha256) then raise exception 'This photo is added already'; end if;
  -- After midnight, the day before still open and today not started: a photo from today's camera is the day before's,
  -- as from its own camera (te_0217; the user, 17 Dec: E1997's page open since the evening was told to end 16 Dec).
  if p_day is null and te_late_day(me) = (shot at time zone 'Asia/Kolkata')::date - 1 then p_day := te_late_day(me); end if;
  if p_day is not null and (p_day is distinct from te_late_day(me) or p_day <> (shot at time zone 'Asia/Kolkata')::date - 1) then
    raise exception 'The trip of % is closed. Start your day', to_char(p_day, 'FMDD Mon');
  end if;
  -- Start my day before the day's photos (te_0156).
  if p_day is null
     and te_rule_from('day_start_from', me) <= (shot at time zone 'Asia/Kolkata')::date
     and not exists (select 1 from te_day_starts s where s.employee_id = me and s.day = (shot at time zone 'Asia/Kolkata')::date) then
    raise exception 'Start my day first';
  end if;
  -- A day not ended is ended before today's photos (te_0155).
  if p_day is null and te_open_day(me) is not null then
    raise exception 'End % first', to_char(te_open_day(me), 'FMDD Mon');
  end if;
  if exists (select 1 from te_day_ends e where e.employee_id = me and e.day = coalesce(p_day, (shot at time zone 'Asia/Kolkata')::date) and e.at < shot) then
    raise exception '% is ended in the app. A photo after it can''t be added', to_char(coalesce(p_day, (shot at time zone 'Asia/Kolkata')::date), 'FMDD Mon');
  end if;
  insert into te_visit_photos (employee_id, day, shot_at, lat, lng, accuracy, place, path, sha256, device_id, device, clock_off_s)
  values (me, coalesce(p_day, (shot at time zone 'Asia/Kolkata')::date), shot, p_lat, p_lng, p_acc, nullif(btrim(p_place), ''), p_path, p_sha256,
    left(nullif(btrim(p_device_id), ''), 64), left(nullif(btrim(p_device), ''), 80), off_s)
  returning * into v;
  return to_jsonb(v);
end $function$;
