-- =============================================================================
-- SpendWise — initial schema
-- Expense-only personal finance. No income, balance or salary concepts.
--
-- Conventions
--   * All money is stored as BIGINT minor units (paise for INR). Never floats.
--   * Every user-owned table has user_id + RLS restricting rows to auth.uid().
--   * Child -> parent references use COMPOSITE foreign keys (id, user_id) so a
--     row can never point at another user's category / merchant / etc.
--     (FK checks bypass RLS, so this is the only real guarantee.)
--   * Enumerations are TEXT + CHECK constraints (easier to evolve than ENUMs).
--   * Timestamps are timestamptz; "local day" is derived at query time with
--     the user's IANA timezone from public.users.timezone.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- users (profile + preferences; 1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.users (
  id                         uuid primary key references auth.users (id) on delete cascade,
  email                      text,
  display_name               text check (char_length(display_name) <= 120),
  currency                   char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  timezone                   text not null default 'Asia/Kolkata' check (char_length(timezone) between 1 and 64),
  -- ISO weekday the week starts on: 1 = Monday ... 7 = Sunday. Product default is Monday.
  week_starts_on             smallint not null default 1 check (week_starts_on between 1 and 7),
  theme                      text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  -- Gmail extraction confidence thresholds (0..1).
  -- confidence >= auto_save  -> saved automatically
  -- review <= confidence < auto_save -> manual review queue
  -- confidence < review      -> ignored (recorded in gmail_processed_messages)
  gmail_auto_save_threshold  numeric(4,3) not null default 0.850 check (gmail_auto_save_threshold between 0 and 1),
  gmail_review_threshold     numeric(4,3) not null default 0.400 check (gmail_review_threshold between 0 and 1),
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint users_thresholds_ordered check (gmail_review_threshold <= gmail_auto_save_threshold)
);
create trigger users_updated_at before update on public.users
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- categories
-- ---------------------------------------------------------------------------
create table public.categories (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.users (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 60),
  slug              text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  icon              text check (char_length(icon) <= 40),     -- lucide icon name
  color             text check (color ~ '^#[0-9a-fA-F]{6}$'),
  -- Used by the insights engine to identify reducible spending. Not a judgement.
  is_discretionary  boolean not null default false,
  is_system         boolean not null default false,          -- seeded default; may be renamed, not deleted
  is_archived       boolean not null default false,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, slug)
);
create trigger categories_updated_at before update on public.categories
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- merchants (normalized platforms: Swiggy, Amazon, ...)
-- ---------------------------------------------------------------------------
create table public.merchants (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.users (id) on delete cascade,
  name                 text not null check (char_length(name) between 1 and 80),
  slug                 text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  default_category_id  uuid,
  website              text check (char_length(website) <= 200),
  is_archived          boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, slug),
  foreign key (default_category_id, user_id)
    references public.categories (id, user_id) on delete set null (default_category_id)
);
create trigger merchants_updated_at before update on public.merchants
  for each row execute function public.set_updated_at();

-- Raw description patterns that resolve to a merchant ("SWIGGY*BLR", "swiggy instamart").
-- Built-in platform rules live in code (src/lib/merchants); these are user-specific overrides.
create table public.merchant_aliases (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users (id) on delete cascade,
  merchant_id  uuid not null,
  pattern      text not null check (char_length(pattern) between 1 and 200),
  match_type   text not null default 'contains' check (match_type in ('exact', 'contains', 'prefix', 'regex')),
  priority     integer not null default 100,                -- lower = evaluated first
  created_at   timestamptz not null default now(),
  -- Patterns are matched case-insensitively; normalize on write.
  constraint merchant_aliases_pattern_lower check (match_type = 'regex' or pattern = lower(pattern)),
  unique (user_id, match_type, pattern),
  foreign key (merchant_id, user_id)
    references public.merchants (id, user_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- payment_methods
-- ---------------------------------------------------------------------------
create table public.payment_methods (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),  -- "Google Pay", "HDFC Credit Card"
  type         text not null check (type in ('upi', 'credit_card', 'debit_card', 'net_banking', 'wallet', 'cash', 'bnpl', 'other')),
  provider     text check (char_length(provider) <= 60),   -- issuing bank / app
  last4        char(4) check (last4 ~ '^[0-9]{4}$'),
  is_archived  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, user_id)
);
create unique index payment_methods_user_name_uq on public.payment_methods (user_id, lower(name));
create trigger payment_methods_updated_at before update on public.payment_methods
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- import_batches (CSV / statement imports)
-- ---------------------------------------------------------------------------
create table public.import_batches (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references public.users (id) on delete cascade,
  filename            text check (char_length(filename) <= 255),
  status              text not null default 'pending' check (status in ('pending', 'completed', 'failed', 'rolled_back')),
  rows_total          integer not null default 0 check (rows_total >= 0),
  rows_imported       integer not null default 0 check (rows_imported >= 0),
  rows_duplicate      integer not null default 0 check (rows_duplicate >= 0),
  rows_invalid        integer not null default 0 check (rows_invalid >= 0),
  column_mapping      jsonb,
  error_message       text,
  created_at          timestamptz not null default now(),
  completed_at        timestamptz,
  unique (id, user_id)
);

-- ---------------------------------------------------------------------------
-- subscriptions (declared before transactions so charges can link to them)
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.users (id) on delete cascade,
  name               text not null check (char_length(name) between 1 and 80),
  merchant_id        uuid,
  category_id        uuid,
  payment_method_id  uuid,
  amount_paise       bigint not null check (amount_paise > 0),
  currency           char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  billing_interval   text not null check (billing_interval in ('weekly', 'monthly', 'quarterly', 'semiannual', 'annual', 'custom')),
  interval_days      integer check (interval_days between 1 and 730),
  last_charged_on    date,
  next_expected_on   date,
  status             text not null default 'active' check (status in ('active', 'paused', 'cancel_requested', 'cancelled')),
  detection          text not null default 'manual' check (detection in ('auto', 'manual')),
  detection_confidence numeric(4,3) check (detection_confidence between 0 and 1),
  user_confirmed     boolean not null default false,       -- user reviewed an auto-detected subscription
  cancelled_on       date,
  notes              text check (char_length(notes) <= 1000),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, user_id),
  constraint subscriptions_custom_interval check (billing_interval <> 'custom' or interval_days is not null),
  foreign key (merchant_id, user_id) references public.merchants (id, user_id) on delete set null (merchant_id),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete set null (category_id),
  foreign key (payment_method_id, user_id) references public.payment_methods (id, user_id) on delete set null (payment_method_id)
);
create index subscriptions_user_status_idx on public.subscriptions (user_id, status);
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- transactions
--
-- kind:   expense  -> money spent (positive amount)
--         refund   -> money returned for an earlier purchase (positive amount, reduces net spend)
--         reversal -> bank/UPI reversal of a debit (positive amount, reduces net spend)
-- status: only 'completed' rows count toward spending. pending / failed /
--         cancelled are stored for auditability but excluded from analytics.
-- Refunds are reported separately from gross spend in every analytics view.
-- ---------------------------------------------------------------------------
create table public.transactions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.users (id) on delete cascade,
  occurred_at        timestamptz not null,
  description        text not null check (char_length(description) between 1 and 500),
  amount_paise       bigint not null check (amount_paise > 0 and amount_paise < 100000000000), -- < ₹1,000 crore
  currency           char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  kind               text not null default 'expense' check (kind in ('expense', 'refund', 'reversal')),
  status             text not null default 'completed' check (status in ('completed', 'pending', 'failed', 'cancelled')),
  category_id        uuid,
  merchant_id        uuid,
  payment_method_id  uuid,
  subscription_id    uuid,
  refund_of_id       uuid,          -- the original expense a refund / reversal relates to (optional)
  reference          text check (char_length(reference) <= 120),   -- UTR / order id / bank ref
  source             text not null default 'manual' check (source in ('manual', 'gmail', 'csv')),
  import_batch_id    uuid,
  -- Excluded from analytics without deleting (e.g. transfer to own account, reimbursable).
  is_excluded        boolean not null default false,
  notes              text check (char_length(notes) <= 2000),
  tags               text[] not null default '{}' check (cardinality(tags) <= 20),
  -- Deterministic fingerprint used for duplicate detection (see src/lib/transactions/dedupe.ts).
  dedupe_key         text check (char_length(dedupe_key) <= 200),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, user_id),
  constraint transactions_refund_link check (refund_of_id is null or kind in ('refund', 'reversal')),
  constraint transactions_not_self_refund check (refund_of_id is null or refund_of_id <> id),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete set null (category_id),
  foreign key (merchant_id, user_id) references public.merchants (id, user_id) on delete set null (merchant_id),
  foreign key (payment_method_id, user_id) references public.payment_methods (id, user_id) on delete set null (payment_method_id),
  foreign key (subscription_id, user_id) references public.subscriptions (id, user_id) on delete set null (subscription_id),
  foreign key (refund_of_id, user_id) references public.transactions (id, user_id) on delete set null (refund_of_id),
  foreign key (import_batch_id, user_id) references public.import_batches (id, user_id) on delete set null (import_batch_id)
);
create index transactions_user_time_idx      on public.transactions (user_id, occurred_at desc);
create index transactions_user_merchant_idx  on public.transactions (user_id, merchant_id, occurred_at desc);
create index transactions_user_category_idx  on public.transactions (user_id, category_id, occurred_at desc);
create index transactions_user_dedupe_idx    on public.transactions (user_id, dedupe_key) where dedupe_key is not null;
create index transactions_user_reference_idx on public.transactions (user_id, reference) where reference is not null;
create index transactions_tags_idx           on public.transactions using gin (tags);
create index transactions_refund_of_idx      on public.transactions (refund_of_id) where refund_of_id is not null;
create trigger transactions_updated_at before update on public.transactions
  for each row execute function public.set_updated_at();

-- Evidence linking external records (Gmail messages, CSV rows) to ONE transaction.
-- An order confirmation, a payment notification and a bank debit alert for the
-- same purchase become three evidence rows on a single transaction, never three
-- expenses. The unique constraint makes every import idempotent.
create table public.transaction_sources (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.users (id) on delete cascade,
  transaction_id   uuid not null,
  source           text not null check (source in ('gmail', 'csv')),
  external_id      text not null check (char_length(external_id) between 1 and 200), -- Gmail message id / CSV row hash
  evidence_type    text not null default 'other' check (evidence_type in (
                     'order_confirmation', 'payment_confirmation', 'bank_debit', 'card_alert',
                     'upi_alert', 'receipt', 'invoice', 'refund_notice', 'statement_row', 'other')),
  confidence       numeric(4,3) check (confidence between 0 and 1),
  created_at       timestamptz not null default now(),
  unique (user_id, source, external_id),
  foreign key (transaction_id, user_id) references public.transactions (id, user_id) on delete cascade
);
create index transaction_sources_txn_idx on public.transaction_sources (transaction_id);

-- Append-only change history for transactions (populated by trigger below).
create table public.transaction_events (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references public.users (id) on delete cascade,
  transaction_id  uuid not null,     -- intentionally no FK: history survives deletion
  action          text not null check (action in ('insert', 'update', 'delete')),
  changes         jsonb not null default '{}',
  created_at      timestamptz not null default now()
);
create index transaction_events_txn_idx on public.transaction_events (user_id, transaction_id, created_at desc);

create or replace function public.log_transaction_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  diff jsonb := '{}';
  k text;
begin
  if tg_op = 'INSERT' then
    insert into public.transaction_events (user_id, transaction_id, action, changes)
    values (new.user_id, new.id, 'insert',
            jsonb_build_object('amount_paise', new.amount_paise, 'kind', new.kind, 'status', new.status, 'source', new.source));
    return new;
  elsif tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(to_jsonb(new)) loop
      if k not in ('updated_at') and (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('from', to_jsonb(old) -> k, 'to', to_jsonb(new) -> k));
      end if;
    end loop;
    if diff <> '{}' then
      insert into public.transaction_events (user_id, transaction_id, action, changes)
      values (new.user_id, new.id, 'update', diff);
    end if;
    return new;
  else
    insert into public.transaction_events (user_id, transaction_id, action, changes)
    values (old.user_id, old.id, 'delete',
            jsonb_build_object('amount_paise', old.amount_paise, 'description', old.description, 'occurred_at', old.occurred_at));
    return old;
  end if;
end;
$$;
create trigger transactions_audit
  after insert or update or delete on public.transactions
  for each row execute function public.log_transaction_event();

-- ---------------------------------------------------------------------------
-- budgets
-- month = first day of the month. category_id NULL = overall monthly budget.
-- is_recurring: applies to later months until a row for a later month overrides it.
-- ---------------------------------------------------------------------------
create table public.budgets (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.users (id) on delete cascade,
  month             date not null check (extract(day from month) = 1),
  category_id       uuid,
  amount_paise      bigint not null check (amount_paise > 0),
  is_recurring      boolean not null default true,
  alert_thresholds  smallint[] not null default '{70,85,100}'
                    check (cardinality(alert_thresholds) between 0 and 6 and 0 < all(alert_thresholds) and 200 >= all(alert_thresholds)),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, user_id),
  unique nulls not distinct (user_id, month, category_id),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete cascade
);
create index budgets_user_month_idx on public.budgets (user_id, month desc);
create trigger budgets_updated_at before update on public.budgets
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- alerts (budget thresholds, unusual spending, sync failures, ...)
-- dedupe_key makes alert generation idempotent, e.g. 'budget:<id>:2026-12:85'.
-- ---------------------------------------------------------------------------
create table public.alerts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id) on delete cascade,
  kind        text not null check (kind in ('budget_threshold', 'unusual_spend', 'subscription_due', 'gmail_sync_failed', 'review_pending')),
  severity    text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  title       text not null check (char_length(title) <= 160),
  body        text check (char_length(body) <= 1000),
  payload     jsonb not null default '{}',
  dedupe_key  text not null check (char_length(dedupe_key) <= 200),
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index alerts_user_unread_idx on public.alerts (user_id, created_at desc) where read_at is null;

-- ---------------------------------------------------------------------------
-- savings_goals (no income: progress = manual contributions or measured
-- reductions in spending against a recorded baseline)
-- ---------------------------------------------------------------------------
create table public.savings_goals (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references public.users (id) on delete cascade,
  name                    text not null check (char_length(name) between 1 and 80),
  target_paise            bigint not null check (target_paise > 0),
  target_date             date,
  tracking_method         text not null default 'manual' check (tracking_method in ('manual', 'spending_reduction')),
  -- spending_reduction: baseline monthly spend for the scope below, captured at goal creation
  scope_category_id       uuid,
  scope_merchant_id       uuid,
  baseline_monthly_paise  bigint check (baseline_monthly_paise >= 0),
  baseline_start          date,
  baseline_end            date,
  status                  text not null default 'active' check (status in ('active', 'achieved', 'archived')),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (id, user_id),
  constraint savings_goals_reduction_baseline check (
    tracking_method <> 'spending_reduction' or baseline_monthly_paise is not null),
  foreign key (scope_category_id, user_id) references public.categories (id, user_id) on delete set null (scope_category_id),
  foreign key (scope_merchant_id, user_id) references public.merchants (id, user_id) on delete set null (scope_merchant_id)
);
create trigger savings_goals_updated_at before update on public.savings_goals
  for each row execute function public.set_updated_at();

create table public.savings_goal_contributions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users (id) on delete cascade,
  goal_id         uuid not null,
  amount_paise    bigint not null check (amount_paise > 0),
  contributed_on  date not null,
  kind            text not null default 'manual' check (kind in ('manual', 'measured_reduction')),
  period_month    date check (period_month is null or extract(day from period_month) = 1),
  note            text check (char_length(note) <= 500),
  created_at      timestamptz not null default now(),
  constraint contributions_measured_has_period check (kind <> 'measured_reduction' or period_month is not null),
  foreign key (goal_id, user_id) references public.savings_goals (id, user_id) on delete cascade
);
-- One measured reduction per goal per month (idempotent recomputation).
create unique index savings_contrib_measured_uq on public.savings_goal_contributions (goal_id, period_month)
  where kind = 'measured_reduction';
create index savings_contrib_goal_idx on public.savings_goal_contributions (goal_id, contributed_on desc);

-- ---------------------------------------------------------------------------
-- Gmail integration
-- ---------------------------------------------------------------------------
create table public.gmail_connections (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null unique references public.users (id) on delete cascade,
  google_email              text not null,
  google_sub                text not null,
  scopes                    text[] not null default '{}',
  -- AES-256-GCM ciphertext produced server-side (src/lib/crypto). Never readable by clients.
  encrypted_refresh_token   text not null,
  encrypted_access_token    text,
  access_token_expires_at   timestamptz,
  key_version               smallint not null default 1,
  history_id                text,                    -- Gmail history cursor for incremental sync
  initial_sync_from         date,                    -- how far back the first sync reads
  status                    text not null default 'active' check (status in ('active', 'needs_reauth', 'revoked', 'error')),
  auto_sync_enabled         boolean not null default true,
  last_synced_at            timestamptz,
  last_error                text check (char_length(last_error) <= 1000),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  unique (id, user_id)
);
create index gmail_connections_autosync_idx on public.gmail_connections (last_synced_at nulls first)
  where status = 'active' and auto_sync_enabled;
create trigger gmail_connections_updated_at before update on public.gmail_connections
  for each row execute function public.set_updated_at();

create table public.gmail_sync_history (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references public.users (id) on delete cascade,
  connection_id          uuid not null,
  trigger                text not null check (trigger in ('initial', 'manual', 'scheduled')),
  status                 text not null default 'running' check (status in ('running', 'succeeded', 'partial', 'failed')),
  start_history_id       text,
  end_history_id         text,
  messages_scanned       integer not null default 0,
  messages_relevant      integer not null default 0,
  transactions_created   integer not null default 0,
  evidence_merged        integer not null default 0,   -- emails attached to an existing transaction
  sent_to_review         integer not null default 0,
  ignored                integer not null default 0,
  errors                 jsonb not null default '[]',  -- [{message_id, code, detail}] — no email content
  error_message          text check (char_length(error_message) <= 1000),
  started_at             timestamptz not null default now(),
  finished_at            timestamptz,
  foreign key (connection_id, user_id) references public.gmail_connections (id, user_id) on delete cascade
);
create index gmail_sync_history_user_idx on public.gmail_sync_history (user_id, started_at desc);
-- At most one running sync per connection (prevents overlapping manual + scheduled runs).
create unique index gmail_sync_one_running_uq on public.gmail_sync_history (connection_id) where status = 'running';

create table public.transaction_review_queue (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references public.users (id) on delete cascade,
  source                 text not null default 'gmail' check (source in ('gmail', 'csv')),
  external_id            text not null check (char_length(external_id) <= 200),
  -- Extracted fields only (amount_paise, occurred_at, merchant_raw, reference,
  -- payment_method_hint, kind, status, evidence_type). Never the email body.
  extracted              jsonb not null,
  confidence             numeric(4,3) not null check (confidence between 0 and 1),
  reasons                text[] not null default '{}',   -- why it was not auto-saved
  suggested_merchant_id  uuid,
  suggested_category_id  uuid,
  possible_duplicate_of  uuid,
  email_from             text check (char_length(email_from) <= 320),
  email_subject          text check (char_length(email_subject) <= 300),
  email_received_at      timestamptz,
  status                 text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'merged')),
  resolved_transaction_id uuid,
  resolved_at            timestamptz,
  created_at             timestamptz not null default now(),
  unique (user_id, source, external_id),
  foreign key (suggested_merchant_id, user_id) references public.merchants (id, user_id) on delete set null (suggested_merchant_id),
  foreign key (suggested_category_id, user_id) references public.categories (id, user_id) on delete set null (suggested_category_id),
  foreign key (possible_duplicate_of, user_id) references public.transactions (id, user_id) on delete set null (possible_duplicate_of),
  foreign key (resolved_transaction_id, user_id) references public.transactions (id, user_id) on delete set null (resolved_transaction_id)
);
create index review_queue_pending_idx on public.transaction_review_queue (user_id, created_at desc) where status = 'pending';

-- Idempotency ledger: every Gmail message the sync has looked at, with outcome.
-- Stores metadata only — no body, no snippet.
create table public.gmail_processed_messages (
  user_id           uuid not null references public.users (id) on delete cascade,
  gmail_message_id  text not null check (char_length(gmail_message_id) <= 64),
  sync_id           uuid references public.gmail_sync_history (id) on delete set null,
  outcome           text not null check (outcome in ('ignored', 'transaction', 'merged', 'review', 'error')),
  parser            text check (char_length(parser) <= 60),
  confidence        numeric(4,3) check (confidence between 0 and 1),
  sender_domain     text check (char_length(sender_domain) <= 253),
  internal_date     timestamptz,
  processed_at      timestamptz not null default now(),
  primary key (user_id, gmail_message_id)
);

-- ---------------------------------------------------------------------------
-- New-user bootstrap: profile row + default categories + cash payment method.
-- These are product defaults, not sample data.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'));

  insert into public.categories (user_id, name, slug, icon, color, is_discretionary, is_system, sort_order)
  values
    (new.id, 'Food delivery',      'food-delivery',     'bike',           '#F97366', true,  true, 10),
    (new.id, 'Dining out',         'dining-out',        'utensils',       '#FB923C', true,  true, 20),
    (new.id, 'Groceries',          'groceries',         'shopping-basket','#84CC16', false, true, 30),
    (new.id, 'Shopping',           'shopping',          'shopping-bag',   '#E879F9', true,  true, 40),
    (new.id, 'Travel & transport', 'travel-transport',  'car',            '#38BDF8', false, true, 50),
    (new.id, 'Fuel',               'fuel',              'fuel',           '#FACC15', false, true, 60),
    (new.id, 'Entertainment',      'entertainment',     'clapperboard',   '#A78BFA', true,  true, 70),
    (new.id, 'Subscriptions',      'subscriptions',     'repeat',         '#818CF8', true,  true, 80),
    (new.id, 'Bills & utilities',  'bills-utilities',   'receipt',        '#2DD4BF', false, true, 90),
    (new.id, 'Health',             'health',            'heart-pulse',    '#F472B6', false, true, 100),
    (new.id, 'Education',          'education',         'graduation-cap', '#60A5FA', false, true, 110),
    (new.id, 'Personal care',      'personal-care',     'sparkles',       '#C084FC', true,  true, 120),
    (new.id, 'Rent & housing',     'rent-housing',      'home',           '#94A3B8', false, true, 130),
    (new.id, 'Gifts & donations',  'gifts-donations',   'gift',           '#FDA4AF', true,  true, 140),
    (new.id, 'Fees & charges',     'fees-charges',      'badge-percent',  '#FCA5A5', false, true, 150),
    (new.id, 'Other',              'other',             'circle-dashed',  '#A1A1AA', false, true, 999);

  insert into public.payment_methods (user_id, name, type) values (new.id, 'Cash', 'cash');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.users                       enable row level security;
alter table public.categories                  enable row level security;
alter table public.merchants                   enable row level security;
alter table public.merchant_aliases            enable row level security;
alter table public.payment_methods             enable row level security;
alter table public.import_batches              enable row level security;
alter table public.subscriptions               enable row level security;
alter table public.transactions                enable row level security;
alter table public.transaction_sources         enable row level security;
alter table public.transaction_events          enable row level security;
alter table public.budgets                     enable row level security;
alter table public.alerts                      enable row level security;
alter table public.savings_goals               enable row level security;
alter table public.savings_goal_contributions  enable row level security;
alter table public.gmail_connections           enable row level security;
alter table public.gmail_sync_history          enable row level security;
alter table public.transaction_review_queue    enable row level security;
alter table public.gmail_processed_messages    enable row level security;

-- Profile: read + update own row only (insert happens via trigger).
create policy users_select_own on public.users for select to authenticated using (id = (select auth.uid()));
create policy users_update_own on public.users for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Fully user-managed tables: CRUD on own rows.
do $$
declare t text;
begin
  foreach t in array array[
    'categories', 'merchants', 'merchant_aliases', 'payment_methods', 'import_batches',
    'subscriptions', 'transactions', 'budgets', 'savings_goals', 'savings_goal_contributions'
  ] loop
    execute format(
      'create policy %1$s_owner_all on public.%1$I for all to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- Read-only for the user; written by trusted server code (service role) or triggers.
create policy transaction_sources_select_own on public.transaction_sources for select to authenticated using (user_id = (select auth.uid()));
create policy transaction_sources_delete_own on public.transaction_sources for delete to authenticated using (user_id = (select auth.uid()));
create policy transaction_events_select_own  on public.transaction_events  for select to authenticated using (user_id = (select auth.uid()));
create policy gmail_sync_history_select_own  on public.gmail_sync_history  for select to authenticated using (user_id = (select auth.uid()));
create policy gmail_processed_select_own     on public.gmail_processed_messages for select to authenticated using (user_id = (select auth.uid()));

-- Alerts: user can read and mark read.
create policy alerts_select_own on public.alerts for select to authenticated using (user_id = (select auth.uid()));
create policy alerts_update_own on public.alerts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Review queue: user can read and resolve (approve/reject); creation is server-side.
create policy review_select_own on public.transaction_review_queue for select to authenticated using (user_id = (select auth.uid()));
create policy review_update_own on public.transaction_review_queue for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Gmail connections: user can see status; tokens are column-restricted below.
create policy gmail_connections_select_own on public.gmail_connections for select to authenticated using (user_id = (select auth.uid()));
create policy gmail_connections_update_own on public.gmail_connections for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- =============================================================================
-- Column privileges
-- =============================================================================
-- Nothing is readable anonymously.
revoke all on all tables in schema public from anon;

-- Token columns are never exposed to browser roles, even for the owner.
revoke all on public.gmail_connections from authenticated;
grant select (id, user_id, google_email, scopes, history_id, initial_sync_from, status,
              auto_sync_enabled, last_synced_at, last_error, created_at, updated_at)
  on public.gmail_connections to authenticated;
grant update (auto_sync_enabled) on public.gmail_connections to authenticated;

-- Users may not rewrite their own audit trail or the trigger-managed id/email.
revoke insert, update, delete on public.transaction_events from authenticated;
revoke insert, update on public.transaction_sources from authenticated;
revoke insert, delete on public.gmail_sync_history, public.gmail_processed_messages from authenticated;
revoke update on public.gmail_sync_history, public.gmail_processed_messages from authenticated;
revoke insert, delete on public.transaction_review_queue from authenticated;
revoke insert, delete on public.alerts from authenticated;
revoke insert, delete on public.users from authenticated;
revoke update on public.users from authenticated;
grant update (display_name, currency, timezone, week_starts_on, theme,
              gmail_auto_save_threshold, gmail_review_threshold)
  on public.users to authenticated;
