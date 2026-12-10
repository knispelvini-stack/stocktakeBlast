-- stocktakeBlast — keep-alive ping.
--
-- Supabase's free plan pauses a project after about a week without activity,
-- which takes the app down for everyone. A daily Vercel cron
-- (api/keepalive.js) calls this function. It returns the server time and
-- touches no table, so it is the one function anon may execute.
-- No DROP statements.

create function public.ping() returns timestamptz
language sql stable security invoker set search_path = public as $$
  select now();
$$;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
