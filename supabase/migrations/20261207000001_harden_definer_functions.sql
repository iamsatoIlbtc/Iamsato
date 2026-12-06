-- Security hardening after the advisor review (lints 0028 and 0029).
--
-- agent_active_stake, agent_rank_of and agent_epoch_streak are SECURITY DEFINER and were executable by
-- anon and authenticated with any agent id, so anyone holding an agent id could read that agent's
-- active stake, rank or streak. Nothing in the application or in any policy calls them as an API role:
-- the mining gate calls them from inside a SECURITY DEFINER trigger function, which runs as the owner.
-- Only the backend (service role) needs to call them directly.
--
-- is_admin, is_moderator and is_not_banned stay executable on purpose. Row-level security policies call
-- them, and a policy runs with the caller's privileges. They return only a boolean about the caller's
-- own account (auth.uid()), so they reveal nothing about anyone else. They cannot be SECURITY INVOKER:
-- they read public.profiles, and the profiles policies call them, which would recurse.

revoke all on function public.agent_active_stake(uuid) from public, anon, authenticated;
revoke all on function public.agent_rank_of(uuid) from public, anon, authenticated;
revoke all on function public.agent_epoch_streak(uuid, bigint) from public, anon, authenticated;

grant execute on function public.agent_active_stake(uuid) to service_role;
grant execute on function public.agent_rank_of(uuid) to service_role;
grant execute on function public.agent_epoch_streak(uuid, bigint) to service_role;
