-- =====================================================================
-- Travel · te_0179 · more than one ticket and service report on a ride
--
-- The user, 1 Dec 2026: "we need option to add mutiple ticket and sr".
--
-- A ride's first ticket stays under the ride's own id (te_0060). Each more ticket has its own id and names its ride
-- in ride_id, so its service report is attached to it like any ticket's (te_0037).
-- =====================================================================

alter table public.te_tickets add column if not exists ride_id uuid;

do $$
declare f text; g text;
begin
  f := pg_get_functiondef('public.te_save_day(uuid, jsonb)'::regprocedure);
  g := replace(f,
    'insert into te_tickets (id, day_id, ticket_no, service_report, place, asset_no)',
    'insert into te_tickets (id, day_id, ticket_no, service_report, place, asset_no, ride_id)');
  g := replace(g,
    'nullif(trim(v->>''asset_no''), '''')
  from jsonb_array_elements(coalesce(p_day->''tickets'', ''[]'')) v where coalesce(trim(v->>''ticket_no''), '''') <> ''''',
    'nullif(trim(v->>''asset_no''), ''''), nullif(v->>''ride_id'', '''')::uuid
  from jsonb_array_elements(coalesce(p_day->''tickets'', ''[]'')) v where coalesce(trim(v->>''ticket_no''), '''') <> ''''');
  g := replace(g,
    'place = excluded.place, asset_no = excluded.asset_no;',
    'place = excluded.place, asset_no = excluded.asset_no, ride_id = excluded.ride_id;');
  if g = f or g !~ 'asset_no, ride_id\)' or g !~ '''ride_id'', ''''\)::uuid' or g !~ 'ride_id = excluded.ride_id' then
    raise exception 'te_save_day is not as expected; nothing changed';
  end if;
  execute g;
end $$;
