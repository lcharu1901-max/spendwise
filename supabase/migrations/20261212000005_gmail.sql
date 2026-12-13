-- =============================================================================
-- SpendWise Phase 6: Gmail sync support.
-- - Disconnect clears tokens but keeps the connection row (status 'revoked') so sync history stays.
-- - Index for evidence matching (same amount within a few days).
-- =============================================================================
alter table public.gmail_connections alter column encrypted_refresh_token drop not null;
alter table public.gmail_connections add constraint gmail_connections_token_when_active
  check (status in ('revoked', 'needs_reauth') or encrypted_refresh_token is not null);

create index if not exists transactions_user_amount_time_idx on public.transactions (user_id, amount_paise, occurred_at);
