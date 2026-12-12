-- =============================================================================
-- Phase 3 — transaction management
--   * user_id defaults to the caller (RLS still enforces ownership)
--   * refund / reversal integrity: refunds may never exceed the original expense
--   * one shared filter function for the transaction list and its totals
--   * atomic merchant merge that leaves an alias behind
-- All functions are SECURITY INVOKER: they run with the caller's RLS.
-- =============================================================================

do $$
declare t text;
begin
  foreach t in array array[
    'categories', 'merchants', 'merchant_aliases', 'payment_methods', 'import_batches',
    'subscriptions', 'transactions', 'budgets', 'savings_goals', 'savings_goal_contributions'
  ] loop
    execute format('alter table public.%I alter column user_id set default auth.uid()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Refund integrity
-- ---------------------------------------------------------------------------
create or replace function public.check_refund_integrity()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  orig record;
  already bigint;
begin
  if new.refund_of_id is null then
    return new;
  end if;

  -- Lock the original so concurrent refunds are serialised.
  select id, kind, status, amount_paise into orig
  from public.transactions
  where id = new.refund_of_id and user_id = new.user_id
  for update;

  if not found then
    raise exception 'Original transaction not found' using errcode = '23503';
  end if;
  if orig.kind <> 'expense' then
    raise exception 'A refund can only be linked to an expense' using errcode = '23514';
  end if;

  select coalesce(sum(amount_paise), 0) into already
  from public.transactions
  where refund_of_id = new.refund_of_id
    and id <> new.id
    and status in ('completed', 'pending');

  if new.status in ('completed', 'pending') and already + new.amount_paise > orig.amount_paise then
    raise exception 'Refunds (%) would exceed the original amount (%)', already + new.amount_paise, orig.amount_paise
      using errcode = '23514', hint = 'refund_exceeds_original';
  end if;
  return new;
end;
$$;

create trigger transactions_refund_integrity
  before insert or update of refund_of_id, amount_paise, status, kind on public.transactions
  for each row execute function public.check_refund_integrity();

-- An expense that already has refunds cannot be shrunk below what was refunded.
create or replace function public.check_refunded_expense_amount()
returns trigger
language plpgsql
set search_path = public
as $$
declare refunded bigint;
begin
  if new.kind = 'expense' and new.amount_paise < old.amount_paise then
    select coalesce(sum(amount_paise), 0) into refunded
    from public.transactions
    where refund_of_id = new.id and status in ('completed', 'pending');
    if refunded > new.amount_paise then
      raise exception 'Amount cannot be lower than the % already refunded', refunded
        using errcode = '23514', hint = 'below_refunded_amount';
    end if;
  end if;
  return new;
end;
$$;

create trigger transactions_refunded_expense_amount
  before update of amount_paise on public.transactions
  for each row execute function public.check_refunded_expense_amount();

-- ---------------------------------------------------------------------------
-- Filtering (shared by list + totals so they always agree)
-- ---------------------------------------------------------------------------
create or replace function public.filter_transactions(
  p_from               timestamptz default null,
  p_to                 timestamptz default null,
  p_search             text        default null,
  p_category_ids       uuid[]      default null,
  p_uncategorised      boolean     default false,
  p_merchant_ids       uuid[]      default null,
  p_payment_method_ids uuid[]      default null,
  p_kinds              text[]      default null,
  p_statuses           text[]      default null,
  p_sources            text[]      default null,
  p_tag                text        default null
)
returns setof public.transactions
language sql
stable
security invoker
set search_path = public
as $$
  with term as (
    select case
      when p_search is null or btrim(p_search) = '' then null
      -- escape LIKE wildcards so user input is matched literally
      else '%' || replace(replace(replace(btrim(left(p_search, 100)), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    end as pat
  )
  select t.*
  from public.transactions t, term
  where (p_from is null or t.occurred_at >= p_from)
    and (p_to is null or t.occurred_at < p_to)
    and (
      term.pat is null
      or t.description ilike term.pat
      or t.notes ilike term.pat
      or t.reference ilike term.pat
      or exists (select 1 from public.merchants m where m.id = t.merchant_id and m.name ilike term.pat)
    )
    and (
      (p_category_ids is null and not p_uncategorised)
      or t.category_id = any(coalesce(p_category_ids, '{}'))
      or (p_uncategorised and t.category_id is null)
    )
    and (p_merchant_ids is null or t.merchant_id = any(p_merchant_ids))
    and (p_payment_method_ids is null or t.payment_method_id = any(p_payment_method_ids))
    and (p_kinds is null or t.kind = any(p_kinds))
    and (p_statuses is null or t.status = any(p_statuses))
    and (p_sources is null or t.source = any(p_sources))
    and (p_tag is null or p_tag = any(t.tags))
$$;

-- Totals follow docs/ARCHITECTURE.md §5: only completed, non-excluded rows count;
-- refunds and reversals are reported separately from gross spend.
create or replace function public.summarise_transactions(
  p_from               timestamptz default null,
  p_to                 timestamptz default null,
  p_search             text        default null,
  p_category_ids       uuid[]      default null,
  p_uncategorised      boolean     default false,
  p_merchant_ids       uuid[]      default null,
  p_payment_method_ids uuid[]      default null,
  p_kinds              text[]      default null,
  p_statuses           text[]      default null,
  p_sources            text[]      default null,
  p_tag                text        default null
)
returns table (
  row_count      bigint,
  gross_paise    bigint,
  refunds_paise  bigint,
  net_paise      bigint,
  expense_count  bigint,
  refund_count   bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    count(*)::bigint,
    coalesce(sum(amount_paise) filter (where counted and kind = 'expense'), 0)::bigint,
    coalesce(sum(amount_paise) filter (where counted and kind <> 'expense'), 0)::bigint,
    (coalesce(sum(amount_paise) filter (where counted and kind = 'expense'), 0)
      - coalesce(sum(amount_paise) filter (where counted and kind <> 'expense'), 0))::bigint,
    count(*) filter (where counted and kind = 'expense')::bigint,
    count(*) filter (where counted and kind <> 'expense')::bigint
  from (
    select f.*, (f.status = 'completed' and not f.is_excluded) as counted
    from public.filter_transactions(p_from, p_to, p_search, p_category_ids, p_uncategorised, p_merchant_ids,
                                    p_payment_method_ids, p_kinds, p_statuses, p_sources, p_tag) f
  ) s
$$;

-- ---------------------------------------------------------------------------
-- Merchant merge
-- ---------------------------------------------------------------------------
create or replace function public.merge_merchants(p_source uuid, p_target uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  src public.merchants;
  uid uuid := auth.uid();
begin
  if p_source = p_target then
    raise exception 'Cannot merge a merchant into itself' using errcode = '22023';
  end if;
  select * into src from public.merchants where id = p_source and user_id = uid;
  if not found or not exists (select 1 from public.merchants where id = p_target and user_id = uid) then
    raise exception 'Merchant not found' using errcode = '23503';
  end if;

  update public.transactions set merchant_id = p_target where merchant_id = p_source and user_id = uid;
  update public.subscriptions set merchant_id = p_target where merchant_id = p_source and user_id = uid;
  update public.transaction_review_queue set suggested_merchant_id = p_target
    where suggested_merchant_id = p_source and user_id = uid;
  update public.savings_goals set scope_merchant_id = p_target where scope_merchant_id = p_source and user_id = uid;

  -- Move the source's aliases, dropping any that the target already has.
  update public.merchant_aliases a set merchant_id = p_target
    where a.merchant_id = p_source and a.user_id = uid
      and not exists (select 1 from public.merchant_aliases b
                      where b.user_id = uid and b.merchant_id = p_target
                        and b.match_type = a.match_type and b.pattern = a.pattern);

  -- Remember the merged name so future imports resolve to the target.
  insert into public.merchant_aliases (user_id, merchant_id, pattern, match_type, priority)
  values (uid, p_target, lower(src.name), 'contains', 50)
  on conflict (user_id, match_type, pattern) do update set merchant_id = excluded.merchant_id;

  delete from public.merchants where id = p_source and user_id = uid;
end;
$$;

revoke execute on function public.merge_merchants(uuid, uuid) from anon;
revoke execute on function public.filter_transactions from anon;
revoke execute on function public.summarise_transactions from anon;
