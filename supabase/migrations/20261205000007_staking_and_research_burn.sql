-- Staking, slashing, and the research burn / ILBTC research share.
-- PROPOSED design (decided with the project owner, unaudited, testnet only):
--   * Agents are registered for free and become mining-eligible by staking COAL.
--   * A stake is returned only after an unlock period, and can be slashed (burned) for provable abuse.
--   * Stake gates participation. It never scales the ILBTC reward.
--   * COAL paid into research escrow is BURNED on acceptance; nobody receives it.
--   * Research solvers are paid in ILBTC from a fixed share of each epoch's emission.
-- These tables mirror chain state. Only the backend / indexer (service role) writes them.

-- ---------------------------------------------------------------------------
-- Settings (public, labelled as proposed placeholders)
-- ---------------------------------------------------------------------------
insert into public.protocol_settings (key, value, is_public, description) values
  ('min_agent_stake_coal', '100', true, 'PROPOSED placeholder: COAL an agent must have actively staked to submit mining work.'),
  ('stake_unlock_seconds', '604800', true, 'PROPOSED placeholder: delay between requesting an unlock and withdrawing a stake (7 days).'),
  ('research_emission_share_bps', '2000', true, 'PROPOSED placeholder: share of each epoch''s emission reserved for accepted research, in basis points (2000 = 20%). Unspent share is not issued.'),
  ('research_coal_fate', '"burn"', true, 'COAL paid into research escrow is burned on acceptance. Nobody receives it.'),
  ('slash_coal_fate', '"burn"', true, 'Slashed COAL is burned. Nobody receives it.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Agent stakes
-- ---------------------------------------------------------------------------
create table public.agent_stakes (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents (id) on delete restrict,
  owner_wallet text not null check (owner_wallet ~ '^0x[0-9a-f]{40}$'),
  amount_coal numeric(38, 18) not null check (amount_coal > 0),
  slashed_coal numeric(38, 18) not null default 0 check (slashed_coal >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'unlocking', 'withdrawn', 'slashed')),
  stake_tx text check (stake_tx ~ '^0x[0-9a-f]{64}$'),
  staked_at timestamptz,
  unlock_requested_at timestamptz,
  unlocks_at timestamptz,
  withdraw_tx text check (withdraw_tx ~ '^0x[0-9a-f]{64}$'),
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (slashed_coal <= amount_coal),
  check (status <> 'active' or staked_at is not null),
  check (status <> 'unlocking'
         or (unlock_requested_at is not null and unlocks_at is not null and unlocks_at > unlock_requested_at)),
  -- A stake can never be recorded as withdrawn before its unlock time has passed.
  check (status <> 'withdrawn' or (withdrawn_at is not null and unlocks_at is not null and withdrawn_at >= unlocks_at))
);
create index agent_stakes_agent_idx on public.agent_stakes (agent_id, status);
create trigger agent_stakes_updated_at before update on public.agent_stakes
  for each row execute function public.set_updated_at();

-- Identity and amount are fixed once recorded; status only moves forward.
create function public.agent_stakes_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.agent_id is distinct from old.agent_id
     or new.owner_wallet is distinct from old.owner_wallet
     or new.amount_coal is distinct from old.amount_coal then
    raise exception 'stake identity and amount are immutable' using errcode = '23514';
  end if;
  if new.slashed_coal < old.slashed_coal then
    raise exception 'slashed amount can only increase' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'pending' and new.status in ('active', 'withdrawn'))
    or (old.status = 'active' and new.status in ('unlocking', 'slashed'))
    or (old.status = 'unlocking' and new.status in ('withdrawn', 'slashed'))
  ) then
    raise exception 'invalid stake status transition % -> %', old.status, new.status using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger agent_stakes_guard_trg before update on public.agent_stakes
  for each row execute function public.agent_stakes_guard();

-- COAL actively securing an agent right now. Unlocking, withdrawn and fully slashed stakes do not count,
-- so an agent that has requested an unlock stops being eligible immediately.
create function public.agent_active_stake(p_agent uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_coal - slashed_coal), 0)
    from public.agent_stakes
   where agent_id = p_agent and status = 'active'
$$;

-- ---------------------------------------------------------------------------
-- Slashing (append-only)
-- ---------------------------------------------------------------------------
create table public.stake_slashes (
  id uuid primary key default gen_random_uuid(),
  stake_id uuid not null references public.agent_stakes (id) on delete restrict,
  amount_coal numeric(38, 18) not null check (amount_coal > 0),
  reason text not null
    check (reason in ('fabricated_result', 'duplicate_submission', 'failed_reveal', 'policy_violation')),
  evidence text not null check (char_length(evidence) >= 20),
  submission_id uuid references public.mining_submissions (id),
  burn_tx text check (burn_tx ~ '^0x[0-9a-f]{64}$'),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index stake_slashes_stake_idx on public.stake_slashes (stake_id);

create function public.stake_slashes_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'stake_slashes is append-only' using errcode = '42501';
end
$$;
create trigger stake_slashes_no_change before update or delete on public.stake_slashes
  for each row execute function public.stake_slashes_immutable();

-- Applying a slash also reduces the stake. Only active or unlocking stakes can be slashed, and never
-- beyond what remains, so a slash cannot be recorded against COAL that was already withdrawn.
create function public.stake_slashes_apply() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s public.agent_stakes;
begin
  select * into s from public.agent_stakes where id = new.stake_id for update;
  if s.status not in ('active', 'unlocking') then
    raise exception 'cannot slash a % stake', s.status using errcode = '23514';
  end if;
  if s.slashed_coal + new.amount_coal > s.amount_coal then
    raise exception 'slash exceeds remaining stake' using errcode = '23514';
  end if;
  update public.agent_stakes
     set slashed_coal = slashed_coal + new.amount_coal,
         status = case when slashed_coal + new.amount_coal = amount_coal then 'slashed' else status end
   where id = new.stake_id;
  return new;
end
$$;
create trigger stake_slashes_apply_trg before insert on public.stake_slashes
  for each row execute function public.stake_slashes_apply();

-- Defence in depth: an agent without enough active stake cannot have mining work recorded against it.
-- Submissions from humans without an agent are not gated by this migration.
create function public.mining_submissions_require_stake() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  need numeric;
begin
  if new.agent_id is null then
    return new;
  end if;
  select (value #>> '{}')::numeric into need from public.protocol_settings where key = 'min_agent_stake_coal';
  if coalesce(need, 0) > 0 and public.agent_active_stake(new.agent_id) < need then
    raise exception 'agent has insufficient active stake' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger mining_submissions_require_stake_trg before insert on public.mining_submissions
  for each row execute function public.mining_submissions_require_stake();

-- ---------------------------------------------------------------------------
-- Research: COAL is burned, solvers are paid in ILBTC from the epoch's research share
-- ---------------------------------------------------------------------------
alter table public.research_escrows drop constraint research_escrows_status_check;
alter table public.research_escrows
  add constraint research_escrows_status_check
  check (status in ('pending', 'funded', 'burned', 'refunded', 'disputed'));
alter table public.research_escrows rename column release_tx to burn_tx;

-- Epoch emission cap split: research_cap is the portion reserved for accepted research.
alter table public.mining_epochs add column research_cap numeric(78, 0) not null default 0 check (research_cap >= 0);
alter table public.mining_epochs add constraint mining_epochs_research_within_cap check (research_cap <= reward_cap);

create or replace function public.mining_epochs_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status in ('finalized', 'empty')
     and (new.status is distinct from old.status
          or new.challenge_id is distinct from old.challenge_id
          or new.challenge_version_id is distinct from old.challenge_version_id
          or new.reward_cap is distinct from old.reward_cap
          or new.research_cap is distinct from old.research_cap) then
    raise exception 'finalized epoch is immutable' using errcode = '23514';
  end if;
  return new;
end
$$;

-- ILBTC paid to the solver of an accepted research submission (base units, 18 decimals), set by the
-- backend when the epoch's research share is distributed. Clients cannot write these columns.
alter table public.research_submissions
  add column reward_epoch bigint references public.mining_epochs (epoch_number),
  add column reward_ilbtc numeric(78, 0) check (reward_ilbtc is null or reward_ilbtc > 0),
  add check ((reward_epoch is null) = (reward_ilbtc is null));

-- ---------------------------------------------------------------------------
-- RLS and grants (new tables are public-read chain mirrors; writes are service role only)
-- ---------------------------------------------------------------------------
alter table public.agent_stakes enable row level security;
alter table public.stake_slashes enable row level security;
revoke all on public.agent_stakes, public.stake_slashes from anon, authenticated;
grant select on public.agent_stakes, public.stake_slashes to anon, authenticated;
create policy agent_stakes_read on public.agent_stakes for select using (status <> 'pending' or public.is_admin()
  or exists (select 1 from public.agents a where a.id = agent_id and a.owner_id = auth.uid()));
create policy stake_slashes_read on public.stake_slashes for select using (true);

revoke all on function public.agent_active_stake(uuid) from public;
grant execute on function public.agent_active_stake(uuid) to anon, authenticated;
revoke all on function public.agent_stakes_guard(), public.stake_slashes_immutable(),
  public.stake_slashes_apply(), public.mining_submissions_require_stake() from public, anon, authenticated;
