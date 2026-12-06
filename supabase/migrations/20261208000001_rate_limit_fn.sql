-- A shared, atomic fixed-window rate limiter for the backend.
--
-- Callers use one bucket name per rule and window, for example 'register:<user id>:3600'.
-- Returns true while the caller is within p_max hits in the current window, false once over.
-- Backend only: the API roles cannot call it, and the table behind it has no client grants.
create function public.rate_limit_hit(p_bucket text, p_window_seconds integer, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  w timestamptz;
  n integer;
begin
  if p_window_seconds < 1 or p_max < 1 or char_length(p_bucket) not between 1 and 200 then
    raise exception 'invalid rate limit arguments' using errcode = '22023';
  end if;
  w := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.api_rate_limits (bucket, window_start, hits)
    values (p_bucket, w, 1)
    on conflict (bucket, window_start) do update set hits = public.api_rate_limits.hits + 1
    returning hits into n;
  -- Tidy up old windows now and then so the table stays small.
  if random() < 0.01 then
    delete from public.api_rate_limits where window_start < now() - interval '2 days';
  end if;
  return n <= p_max;
end
$$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
