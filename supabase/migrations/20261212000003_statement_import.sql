-- =============================================================================
-- SpendWise: statement (CSV) import in one round-trip.
--
-- Rows are prepared and validated in the app (src/server/actions/import.ts).
-- This function inserts them atomically for the calling user.
--
-- security definer because users may not insert transaction_sources directly (evidence is
-- system-written). Safety without RLS: every row is written with user_id = auth.uid(), and the
-- composite foreign keys (x_id, user_id) -> (id, user_id) reject any category / merchant /
-- payment method / batch id that is not the caller's. All transaction triggers still run.
-- Idempotency: a row whose hash already
-- exists in transaction_sources (source 'csv') is skipped, so re-importing a
-- statement never creates duplicates, even when two imports race.
-- =============================================================================

create or replace function public.import_statement_rows(p_batch_id uuid, p_rows jsonb)
returns table (imported integer, skipped integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  new_id uuid;
  n_imported integer := 0;
  n_skipped integer := 0;
  batch record;
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'p_rows must be an array of at most 5000 rows' using errcode = '22023';
  end if;

  select id, status into batch from public.import_batches where id = p_batch_id and user_id = uid for update;
  if not found then
    raise exception 'Import batch not found' using errcode = '23503';
  end if;
  if batch.status <> 'pending' then
    raise exception 'Import batch already finished' using errcode = '23514', hint = 'batch_finished';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    if exists (
      select 1 from public.transaction_sources
      where user_id = uid and source = 'csv' and external_id = r->>'hash'
    ) then
      n_skipped := n_skipped + 1;
      continue;
    end if;

    begin
      insert into public.transactions (
        user_id, occurred_at, description, amount_paise, kind, status, category_id, merchant_id,
        payment_method_id, reference, source, import_batch_id, dedupe_key, tags
      ) values (
        uid,
        (r->>'occurred_at')::timestamptz,
        r->>'description',
        (r->>'amount_paise')::bigint,
        coalesce(r->>'kind', 'expense'),
        'completed',
        nullif(r->>'category_id', '')::uuid,
        nullif(r->>'merchant_id', '')::uuid,
        nullif(r->>'payment_method_id', '')::uuid,
        nullif(r->>'reference', ''),
        'csv',
        p_batch_id,
        r->>'dedupe_key',
        coalesce(array(select jsonb_array_elements_text(r->'tags')), '{}')
      ) returning id into new_id;

      insert into public.transaction_sources (user_id, transaction_id, source, external_id, evidence_type, confidence)
      values (uid, new_id, 'csv', r->>'hash', 'statement_row', 1);

      n_imported := n_imported + 1;
    exception when unique_violation then
      -- A concurrent import inserted the same row first; this row's insert is rolled back to the savepoint.
      n_skipped := n_skipped + 1;
    end;
  end loop;

  update public.import_batches
     set rows_imported = n_imported,
         rows_duplicate = rows_duplicate + n_skipped,
         status = 'completed',
         completed_at = now()
   where id = p_batch_id and user_id = uid;

  return query select n_imported, n_skipped;
end;
$$;

revoke execute on function public.import_statement_rows(uuid, jsonb) from public, anon;
grant execute on function public.import_statement_rows(uuid, jsonb) to authenticated;

-- Roll back a whole import (the user changed their mind). Deleting the transactions cascades to
-- their transaction_sources, so the same file can be imported again afterwards.
create or replace function public.rollback_import_batch(p_batch_id uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  n integer;
begin
  perform 1 from public.import_batches where id = p_batch_id and status = 'completed' for update;
  if not found then
    raise exception 'Only a completed import can be undone' using errcode = '23514', hint = 'batch_not_completed';
  end if;
  delete from public.transactions where import_batch_id = p_batch_id;
  get diagnostics n = row_count;
  update public.import_batches set status = 'rolled_back' where id = p_batch_id;
  return n;
end;
$$;

revoke execute on function public.rollback_import_batch(uuid) from public, anon;
grant execute on function public.rollback_import_batch(uuid) to authenticated;
