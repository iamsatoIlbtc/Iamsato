-- Account erasure. Before this, an account with any XP could not be deleted: the append-only
-- ledgers rejected the cascade, and several history columns blocked removing the profile.
--
-- Design:
--   * public.erase_account(user) is the ONLY way to erase. It refuses while money is held.
--   * Personal data goes: the auth user, profile, wallets, agents, credentials, progress, XP.
--   * Protocol history stays but loses its owner: submissions, claims and reviews keep their
--     records with the person's id set to NULL. Audit logs stay; they hold ids, not personal data.
--   * Ledger immutability is unchanged for everything else. Only a DELETE, inside erase_account,
--     is let through, by a transaction-local flag that clients cannot set (no exposed function does).
-- On-chain records are public and permanent; no database can erase them.

-- 1. Ledgers: still append-only, except for deletes made by erase_account.
create or replace function public.reputation_events_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('ilbtc.erasing_account', true) = 'on' then
    return old;
  end if;
  raise exception 'reputation_events is append-only' using errcode = '42501';
end
$$;

create or replace function public.agent_quest_progress_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('ilbtc.erasing_account', true) = 'on' then
    return old;
  end if;
  raise exception 'quest progress is append-only' using errcode = '42501';
end
$$;

create or replace function public.stake_slashes_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('ilbtc.erasing_account', true) = 'on' then
    return old;
  end if;
  raise exception 'stake_slashes is append-only' using errcode = '42501';
end
$$;

-- 2. History that points at a person or an agent must not block their removal: set it to NULL.
-- agent_stakes keeps RESTRICT on purpose, because staked COAL must be withdrawn first.
--
-- Dropping NOT NULL would also drop rules such as "mining needs an agent". So every column that was
-- NOT NULL gets a trigger that still refuses a missing value, except when erase_account nulls it.
create function public.require_unless_erasing() returns trigger
language plpgsql set search_path = '' as $$
declare
  col text := tg_argv[0];
begin
  if to_jsonb(new) ->> col is null
     and not (tg_op = 'UPDATE' and current_setting('ilbtc.erasing_account', true) = 'on') then
    raise exception 'null value in column "%" of relation "%" violates not-null constraint', col, tg_table_name
      using errcode = '23502';
  end if;
  return new;
end
$$;

do $fk$
declare
  c record;
  tbl text;
  col text;
begin
  for c in
    select con.oid, con.conname, con.conrelid::regclass::text as tbl, con.confrelid::regclass::text as ref,
           att.attname as col, att.attnotnull as was_required
      from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
     where con.contype = 'f'
       and array_length(con.conkey, 1) = 1
       and con.confrelid in ('public.profiles'::regclass, 'public.agents'::regclass)
       and con.confdeltype in ('a', 'r')
       and con.conrelid <> 'public.agent_stakes'::regclass
  loop
    tbl := c.tbl;
    col := c.col;
    execute format('alter table %s alter column %I drop not null', tbl, col);
    if c.was_required then
      execute format(
        'create trigger %I before insert or update on %s for each row execute function public.require_unless_erasing(%L)',
        'require_' || replace(tbl, 'public.', '') || '_' || col, tbl, col);
    end if;
    execute format('alter table %s drop constraint %I', tbl, c.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references %s (id) on delete set null',
                   tbl, c.conname, col, c.ref);
  end loop;
end
$fk$;

-- 3. The erase function.
create function public.erase_account(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n_stakes int;
  n_escrows int;
  n_requests int;
  n_agents int;
begin
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'no such account' using errcode = 'P0002';
  end if;

  select count(*) into n_stakes
    from public.agent_stakes s join public.agents a on a.id = s.agent_id
   where a.owner_id = p_user and s.status in ('pending', 'active', 'unlocking');

  select count(*) into n_escrows
    from public.research_escrows e join public.research_requests r on r.id = e.request_id
   where r.requester_id = p_user and e.status in ('pending', 'funded', 'disputed');

  select count(*) into n_requests
    from public.research_requests r
   where (r.requester_id = p_user or r.assigned_researcher_id = p_user)
     and r.status in ('open', 'in_progress', 'submitted', 'disputed');

  if n_stakes + n_escrows + n_requests > 0 then
    raise exception 'ACCOUNT_HOLDS stakes=% escrows=% requests=%', n_stakes, n_escrows, n_requests
      using errcode = 'P0001';
  end if;

  select count(*) into n_agents from public.agents where owner_id = p_user;

  perform set_config('ilbtc.erasing_account', 'on', true);

  delete from public.stake_slashes
   where stake_id in (select s.id from public.agent_stakes s join public.agents a on a.id = s.agent_id where a.owner_id = p_user);
  delete from public.agent_stakes
   where agent_id in (select id from public.agents where owner_id = p_user);
  -- Cascades to the profile, wallets, agents, credentials, quest progress, XP and notifications.
  delete from auth.users where id = p_user;

  perform set_config('ilbtc.erasing_account', 'off', true);

  insert into public.audit_logs (actor_kind, action, target_table, target_id, details)
  values ('system', 'account_erased', 'auth.users', p_user::text, jsonb_build_object('agents_removed', n_agents));

  return jsonb_build_object('erased', true, 'agents_removed', n_agents);
end
$$;
revoke all on function public.erase_account(uuid) from public, anon, authenticated;
grant execute on function public.erase_account(uuid) to service_role;
