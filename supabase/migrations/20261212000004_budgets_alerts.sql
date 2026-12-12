-- =============================================================================
-- SpendWise Phase 5: budgets and budget alerts.
--
-- 1. budgets.active: an inactive row is a "stopped from this month" marker. Recurring budgets
--    apply to later months until a later row overrides them; an inactive recurring row ends one.
-- 2. refresh_budget_alerts(): idempotently raises threshold alerts (default 70/85/100%) for the
--    caller's effective budgets in the current month of THEIR timezone. Only the highest crossed
--    threshold is inserted per run, and dedupe_key = budget:<category|overall>:<yyyy-mm>:<pct>
--    makes repeated runs (and races) harmless. Alerts are system-written, so users cannot insert
--    them directly; the function is security definer and pinned to auth.uid().
-- 3. Users may only change alerts.read_at.
-- =============================================================================

alter table public.budgets add column active boolean not null default true;
alter table public.budgets drop constraint budgets_amount_paise_check;
alter table public.budgets add constraint budgets_amount_check check (amount_paise > 0 or not active);

revoke update on public.alerts from authenticated;
grant update (read_at) on public.alerts to authenticated;

-- Effective budgets for the month starting at p_month (first day), for one user.
create or replace function public.effective_budgets(p_user uuid, p_month date)
returns table (budget_id uuid, category_id uuid, amount_paise bigint, alert_thresholds smallint[], from_month date)
language sql
stable
security invoker
set search_path = public
as $$
  select b.id, b.category_id, b.amount_paise, b.alert_thresholds, b.month
  from (
    select distinct on (category_id) *
    from public.budgets
    where user_id = p_user and month <= p_month and (month = p_month or is_recurring)
    order by category_id, month desc
  ) b
  where b.active;
$$;

-- Internal: not executable by browser roles.
create or replace function public.refresh_budget_alerts_for(p_user uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  tz text;
  month_start date;
  start_ts timestamptz;
  b record;
  spent bigint;
  pct numeric;
  top smallint;
  cat_name text;
  inserted integer := 0;
  n integer;
begin
  select timezone into tz from public.users where id = p_user;
  if tz is null then return 0; end if;
  month_start := date_trunc('month', now() at time zone tz)::date;
  start_ts := month_start::timestamp at time zone tz;

  for b in select * from public.effective_budgets(p_user, month_start) loop
    select coalesce(sum(case when t.kind = 'expense' then t.amount_paise else -t.amount_paise end), 0)
      into spent
      from public.transactions t
     where t.user_id = p_user and t.status = 'completed' and not t.is_excluded
       and t.occurred_at >= start_ts and t.occurred_at < now()
       and (b.category_id is null or t.category_id = b.category_id);

    pct := spent * 100.0 / b.amount_paise;
    select max(x) into top from unnest(b.alert_thresholds) x where x <= pct;
    if top is null then continue; end if;

    select name into cat_name from public.categories where id = b.category_id and user_id = p_user;

    insert into public.alerts (user_id, kind, severity, title, payload, dedupe_key)
    values (
      p_user, 'budget_threshold',
      case when top >= 100 then 'critical' when top >= 85 then 'warning' else 'info' end,
      left(case
        when top >= 100 then coalesce(cat_name || ' budget', 'Monthly budget') || ' exceeded'
        else coalesce(cat_name || ' budget', 'Monthly budget') || ' ' || top || '% used'
      end, 160),
      jsonb_build_object(
        'category_id', b.category_id, 'category_name', cat_name, 'month', to_char(month_start, 'YYYY-MM'),
        'threshold', top, 'spent_paise', spent, 'budget_paise', b.amount_paise,
        'utilisation', round(pct, 1)
      ),
      'budget:' || coalesce(b.category_id::text, 'overall') || ':' || to_char(month_start, 'YYYY-MM') || ':' || top
    )
    on conflict (user_id, dedupe_key) do nothing;
    get diagnostics n = row_count;
    inserted := inserted + n;
  end loop;
  return inserted;
end;
$$;
revoke execute on function public.refresh_budget_alerts_for(uuid) from public, anon, authenticated;
grant execute on function public.refresh_budget_alerts_for(uuid) to service_role;

-- Callable by a signed-in user for themselves only.
create or replace function public.refresh_budget_alerts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  return public.refresh_budget_alerts_for(auth.uid());
end;
$$;
revoke execute on function public.refresh_budget_alerts() from public, anon;
grant execute on function public.refresh_budget_alerts() to authenticated;
revoke execute on function public.effective_budgets(uuid, date) from public, anon;
grant execute on function public.effective_budgets(uuid, date) to authenticated, service_role;
