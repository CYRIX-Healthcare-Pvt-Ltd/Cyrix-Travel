/*
  te_0218 — a visit photo SW Admin puts in to mend a bug says so (the user, 18 Dec, Adith P K E1997: "before end my
  day of 16th add, 17th 09:29 photo … same location also and in observation say added by software admin due to bug").
  te_visit_photos.admin_note; te_claim hands it to the claim page, which shows it as an observation (info).
*/
alter table public.te_visit_photos add column if not exists admin_note text;

do $$
declare f text;
  was text := $q$'device_id', v.device_id, 'device', v.device)$q$;
begin
  f := pg_get_functiondef('public.te_claim'::regproc);
  if position(was in f) = 0 then raise exception 'te_claim changed'; end if;
  execute replace(f, was, $q$'device_id', v.device_id, 'device', v.device, 'admin_note', v.admin_note)$q$);
end $$;
