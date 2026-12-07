/* te_0195 · The km vs map card shows this month only; no falling back to last month (the user, 4 Dec). */
do $$
declare f text := pg_get_functiondef('public.te_my_km_vs_map'::regproc);
begin
  if position('array[mon, (mon - interval ''1 month'')::date]' in f) = 0 then raise exception 'te_my_km_vs_map changed'; end if;
  execute replace(f, 'array[mon, (mon - interval ''1 month'')::date]', 'array[mon]');
end $$;
