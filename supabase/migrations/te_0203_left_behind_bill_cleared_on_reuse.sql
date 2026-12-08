-- te_0203 (8 Dec): te_0202 let a left-behind bill pass the check, but the unique index te_bills_same_file (sha256)
-- still refused the insert (Roshan Yeldo, 9:23 pm). Now the left-behind row (its line removed, over 10 minutes old)
-- is cleared before the new one goes in. A fresh one (line maybe not saved yet) still counts as used.

create or replace function public.te_add_bill(p_claim uuid, p_kind text, p_owner uuid, p_path text, p_name text, p_sha256 text, p_phash bigint, p_amount numeric, p_date date, p_billno text, p_phash2 text default null::text, p_refs text[] default null::text[])
returns uuid language plpgsql security definer set search_path to 'public' as $f$
declare used text; bid uuid;
begin
  if not te_can_edit(p_claim) then raise exception 'This claim cannot be changed now'; end if;
  select te_bill_label(b) into used from te_bills b
  where b.sha256 = p_sha256 and (te_bill_live(b) or b.created_at >= now() - interval '10 minutes') limit 1;
  if used is not null then raise exception '% as %', case when p_kind = 'report' then 'Same file' else 'Same bill' end, used; end if;
  delete from te_bills b where b.sha256 = p_sha256 and not te_bill_live(b);
  -- Already on an earlier line (te_0047): the same booking, the same bill number and amount, or the same picture.
  if p_kind <> 'report' then
    used := te_bill_twin(p_claim, p_phash2, p_billno, p_amount, p_refs);
    if used is not null then raise exception 'Already added on %', used; end if;
  end if;
  insert into te_bills (claim_id, owner_kind, owner_id, path, name, sha256, phash, phash2, ocr_amount, ocr_date, ocr_billno, uploaded_by, refs)
  values (p_claim, p_kind, p_owner, p_path, p_name, p_sha256, p_phash, nullif(p_phash2, ''), p_amount, p_date, nullif(trim(p_billno), ''), current_employee_id(),
    coalesce((select array_agg(distinct upper(btrim(x))) from unnest(p_refs) x where length(btrim(x)) >= 5), '{}'))
  returning id into bid;
  perform te_apply_company(p_claim);
  return bid;
end $f$;
