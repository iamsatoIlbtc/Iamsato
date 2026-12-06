-- The backend (service role) must be able to use every public object.
--
-- Supabase normally grants these through default privileges, but those only cover objects created by
-- the usual owner. On a project whose migrations were applied another way the service role ended up
-- with no privileges at all, so every backend write failed (wallet linking, agent registration,
-- credentials, quest progress). Grant them explicitly so the schema never depends on default privileges.
--
-- The service role bypasses row-level security by design. Immutability rules (append-only tables,
-- finalised epochs, quest order) are triggers, and triggers still apply to it.
-- The API roles (anon, authenticated) are not touched here: their access stays exactly as granted by
-- the row-level security migration.

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
