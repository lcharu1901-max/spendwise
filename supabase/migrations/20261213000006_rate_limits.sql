-- Fixed-window rate limiting for server-side operations.
-- Keys are opaque strings built server-side (e.g. "magic:<sha256(email)>", "export:<user uuid>").
-- No user ever reads or writes this table: RLS on, no policies, function callable by service_role only.
create table public.rate_limits (
  key           text not null check (char_length(key) between 1 and 200),
  window_start  timestamptz not null,
  hits          integer not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
create index rate_limits_window_idx on public.rate_limits (window_start);

-- Records one hit and returns true when the caller is still within `p_max` hits for the current window.
create or replace function public.rate_limit_hit(p_key text, p_window_seconds integer, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  n integer;
begin
  if p_window_seconds < 1 or p_max < 1 then raise exception 'invalid rate limit'; end if;
  insert into public.rate_limits as r (key, window_start, hits) values (p_key, w, 1)
    on conflict (key, window_start) do update set hits = r.hits + 1
    returning hits into n;
  -- Opportunistic cleanup of old windows (cheap, bounded).
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;
  return n <= p_max;
end;
$$;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
