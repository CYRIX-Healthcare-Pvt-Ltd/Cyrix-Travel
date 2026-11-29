/*
  te_0178 — End my day pressed the next morning counts too (the user, 29 Nov: "end my day gets location so no need of
  photo"): the day's last ride whose To is within 100 m of where End my day was pressed needs no visit photo, whenever
  it was pressed. Drops te_0177's next-morning condition; visits.ts endOf does the same.
*/
do $$
declare f text; fn text;
  cut text := ' and (e.at at time zone ''Asia/Kolkata'') < dd.day + interval ''1 day 5 hours''';
begin
  foreach fn in array array['public.te_rides_without_photo(uuid)', 'public.te_submit(uuid)'] loop
    f := pg_get_functiondef(fn::regprocedure);
    if position(cut in f) = 0 then continue; end if;
    execute replace(f, cut, '');
  end loop;
end $$;
