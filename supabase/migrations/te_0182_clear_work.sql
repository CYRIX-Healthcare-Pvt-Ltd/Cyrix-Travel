-- te_0182 · A person removes their own work location (the user, 2 Dec: "for work we need delete button"; engineers set
-- it by mistake). Days saved before keep their amounts; days saved after treat home to that place as a normal ride.
create or replace function public.travel_clear_work() returns void
language plpgsql security definer set search_path to 'public' as $f$
begin
  if not travel_has_access() then raise exception 'Travel Expense has not been given to you yet'; end if;
  delete from travel_works where employee_id = current_employee_id();
end $f$;
revoke all on function public.travel_clear_work() from public, anon;
grant execute on function public.travel_clear_work() to authenticated;
