/*
  te_0177 — The day's last ride that ends where End my day was pressed needs no visit photo, wherever that is, not only
  at Home (the user, 29 Nov: a Taxi · Bike ride to Kandakoor Mall, ended there with End my day, asked for a visit
  photo). Mid-day rides still need theirs. End my day pressed the next morning (te_0150) does not count. visits.ts
  needsPhoto does the same in the app.
*/
do $$
declare f text; fn text; a text;
begin
  foreach fn in array array['public.te_rides_without_photo(uuid)', 'public.te_submit(uuid)'] loop
    f := pg_get_functiondef(fn::regprocedure);
    if position('te_day_ends e on e.employee_id = cc.employee_id' in f) > 0 then continue; end if;
    foreach a in array array['x', 'r'] loop
      if position('and ' || a || '.to_lat is not null and (lower(' in f) > 0 then
        f := replace(f, 'and ' || a || '.to_lat is not null and (lower(',
          'and ' || a || '.to_lat is not null and not exists (select 1 from te_days dd join te_claims cc on cc.id = dd.claim_id'
          || ' join te_day_ends e on e.employee_id = cc.employee_id and e.day = dd.day'
          || ' where dd.id = ' || a || '.day_id and te_m(e.lat, e.lng, ' || a || '.to_lat, ' || a || '.to_lng) <= 100'
          || ' and (e.at at time zone ''Asia/Kolkata'') < dd.day + interval ''1 day 5 hours'''
          || ' and not exists (select 1 from te_rides z where z.day_id = ' || a || '.day_id and z.seq > ' || a || '.seq and z.to_lat is not null))'
          || ' and (lower(');
      end if;
    end loop;
    if position('te_day_ends e on e.employee_id = cc.employee_id' in f) = 0 then raise exception '% changed', fn; end if;
    execute f;
  end loop;
end $$;
