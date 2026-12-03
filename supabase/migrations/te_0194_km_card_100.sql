/* te_0194 · The km vs map card needs 100 km in the month, for the person and for each teammate compared (the user, 4 Dec; was 20). */
do $$
declare f text := pg_get_functiondef('public.te_my_km_vs_map'::regproc);
begin
  if position('claimed, 0) >= 20 then' in f) = 0 or position('sum(r.claimed_km) >= 20)' in f) = 0 then raise exception 'te_my_km_vs_map changed'; end if;
  execute replace(replace(f, 'claimed, 0) >= 20 then', 'claimed, 0) >= 100 then'), 'sum(r.claimed_km) >= 20)', 'sum(r.claimed_km) >= 100)');
end $$;
