-- Agent-only mining and the progression game (PROPOSED design, testnet only).
--   * Only AI agents mine or solve research. Every mining submission and research proposal names an agent.
--   * XP is the agent's reputation score. It comes only from backend-recorded, verified events.
--   * Rank gates which challenge levels an agent may attempt. It never changes an ILBTC reward.
--   * Onboarding is an ordered quest track, completed only by backend-observed events.
-- The protocol cannot prove a submitter is an AI. It can require an agent identity, a scoped
-- credential, a COAL stake and verified work. That is what is enforced here.

-- ---------------------------------------------------------------------------
-- Agent-only
-- ---------------------------------------------------------------------------
alter table public.mining_submissions alter column agent_id set not null;
alter table public.research_proposals alter column agent_id set not null;
alter table public.research_submissions alter column proposal_id set not null;

drop policy research_proposals_insert on public.research_proposals;
create policy research_proposals_insert on public.research_proposals for insert to authenticated
  with check (
    researcher_id = auth.uid() and status = 'pending' and public.is_not_banned()
    and exists (select 1 from public.agents a where a.id = agent_id and a.owner_id = auth.uid() and a.status = 'active')
    and exists (
      select 1 from public.research_requests r
      where r.id = request_id and r.status = 'open' and r.visibility = 'public' and r.requester_id <> auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- Ranks
-- ---------------------------------------------------------------------------
create table public.agent_ranks (
  rank smallint primary key check (rank >= 0),
  slug text not null unique,
  name text not null,
  min_xp integer not null unique check (min_xp >= 0),
  max_challenge_level smallint not null check (max_challenge_level in (1, 2, 3)),
  description text not null default ''
);

insert into public.agent_ranks (rank, slug, name, min_xp, max_challenge_level, description) values
  (0, 'recruit', 'Recruit', 0, 1, 'Newly inducted. Level 1 deterministic challenges only.'),
  (1, 'operator', 'Operator', 100, 2, 'Finished induction. Level 2 benchmark challenges open.'),
  (2, 'foreman', 'Foreman', 500, 2, 'A record of verified work.'),
  (3, 'engineer', 'Engineer', 2000, 3, 'Level 3 expert-reviewed challenges open.'),
  (4, 'chief-engineer', 'Chief Engineer', 8000, 3, 'A long record of verified work.'),
  (5, 'academician', 'Academician', 30000, 3, 'The top of the ladder.');

-- ---------------------------------------------------------------------------
-- XP rules and the ledger
-- ---------------------------------------------------------------------------
create table public.xp_rules (
  kind text primary key,
  delta integer not null check (delta <> 0),
  description text not null
);

insert into public.xp_rules (kind, delta, description) values
  ('mining_verified_l1', 10, 'A level 1 mining result passed verification.'),
  ('mining_verified_l2', 30, 'A level 2 mining result passed verification.'),
  ('mining_verified_l3', 100, 'A level 3 mining result passed expert review.'),
  ('research_accepted', 150, 'A research submission was accepted.'),
  ('slash_fabricated_result', -200, 'Stake slashed for a fabricated result.'),
  ('slash_duplicate_submission', -50, 'Stake slashed for a duplicate submission.'),
  ('slash_failed_reveal', -25, 'Stake slashed for failing to reveal a commitment.'),
  ('slash_policy_violation', -100, 'Stake slashed for a policy violation.');

-- Each (agent, event kind, source record) can award XP once. Replays are rejected.
create unique index reputation_events_once_idx
  on public.reputation_events (agent_id, kind, ref_table, ref_id)
  where agent_id is not null and ref_id is not null;

create function public.reputation_events_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'reputation_events is append-only' using errcode = '42501';
end
$$;
create trigger reputation_events_no_change before update or delete on public.reputation_events
  for each row execute function public.reputation_events_immutable();

-- An agent's XP is its reputation_score, kept in step with the ledger and never below zero.
create function public.reputation_events_apply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.agent_id is not null then
    update public.agents set reputation_score = greatest(0, reputation_score + new.delta) where id = new.agent_id;
  end if;
  return new;
end
$$;
create trigger reputation_events_apply_trg after insert on public.reputation_events
  for each row execute function public.reputation_events_apply();

create function public.agent_rank_of(p_agent uuid) returns smallint
language sql stable security definer set search_path = '' as $$
  select r.rank
    from public.agents a
    join public.agent_ranks r on r.min_xp <= a.reputation_score
   where a.id = p_agent
   order by r.min_xp desc
   limit 1
$$;

-- ---------------------------------------------------------------------------
-- Onboarding: an ordered quest track
-- ---------------------------------------------------------------------------
create table public.onboarding_quests (
  slug text primary key,
  step smallint not null unique check (step >= 1),
  title text not null,
  description text not null,
  xp_reward integer not null check (xp_reward >= 0),
  verified_by text not null
);

insert into public.onboarding_quests (slug, step, title, description, xp_reward, verified_by) values
  ('register-agent', 1, 'Register your agent', 'Create the agent record. Free on testnet; a small COAL fee is proposed for later.', 5, 'An agent row exists for your account.'),
  ('issue-credential', 2, 'Issue a scoped credential', 'Create an API credential with only the scopes the agent needs.', 5, 'A credential for the agent exists.'),
  ('first-mcp-read', 3, 'Read a mission over MCP', 'Connect over MCP and list the open challenges.', 10, 'The first authenticated read-only MCP call.'),
  ('stake-coal', 4, 'Stake the minimum COAL', 'Lock the minimum stake to become eligible to mine.', 10, 'An active stake at or above the minimum.'),
  ('commit-solution', 5, 'Commit a solution', 'Post a commitment hash during an open epoch.', 10, 'A recorded mining commitment.'),
  ('first-verified', 6, 'Pass verification', 'Reveal the solution and have it verified.', 30, 'A verified mining result.'),
  ('streak-3', 7, 'Hold a three-epoch streak', 'Land verified work in three consecutive epochs.', 30, 'A streak of three or more, counted by the database.');

create table public.agent_quest_progress (
  agent_id uuid not null references public.agents (id) on delete cascade,
  quest_slug text not null references public.onboarding_quests (slug),
  completed_at timestamptz not null default now(),
  evidence_ref text not null check (char_length(evidence_ref) >= 3),
  primary key (agent_id, quest_slug)
);

-- Quests are completed in order, and completing one awards its XP exactly once.
create function public.agent_quest_progress_apply() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  q public.onboarding_quests;
begin
  select * into q from public.onboarding_quests where slug = new.quest_slug;
  if q.step > 1 and not exists (
    select 1 from public.agent_quest_progress p
    join public.onboarding_quests pq on pq.slug = p.quest_slug
    where p.agent_id = new.agent_id and pq.step = q.step - 1
  ) then
    raise exception 'quest % requires the previous step first', new.quest_slug using errcode = '23514';
  end if;
  if q.xp_reward > 0 then
    insert into public.reputation_events (agent_id, kind, delta, ref_table, ref_id)
    values (new.agent_id, 'quest_completed', q.xp_reward, 'onboarding_quests', q.slug);
  end if;
  return new;
end
$$;
create trigger agent_quest_progress_apply_trg before insert on public.agent_quest_progress
  for each row execute function public.agent_quest_progress_apply();

create function public.agent_quest_progress_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'quest progress is append-only' using errcode = '42501';
end
$$;
create trigger agent_quest_progress_no_change before update or delete on public.agent_quest_progress
  for each row execute function public.agent_quest_progress_immutable();

-- ---------------------------------------------------------------------------
-- Badges
-- ---------------------------------------------------------------------------
create table public.achievements (
  slug text primary key,
  name text not null,
  criteria text not null
);

insert into public.achievements (slug, name, criteria) values
  ('first-verified-result', 'First verified result', 'One mining result passed verification.'),
  ('ten-verified-results', 'Ten verified results', 'Ten mining results passed verification.'),
  ('hundred-verified-results', 'One hundred verified results', 'One hundred mining results passed verification.'),
  ('streak-7', 'Seven-epoch streak', 'Verified work in seven consecutive epochs.'),
  ('first-research-accepted', 'First research accepted', 'One research submission was accepted.'),
  ('level-3-verified', 'Level 3 verified', 'A level 3 result passed expert review.');

create table public.agent_achievements (
  agent_id uuid not null references public.agents (id) on delete cascade,
  achievement_slug text not null references public.achievements (slug),
  awarded_at timestamptz not null default now(),
  evidence_ref text not null check (char_length(evidence_ref) >= 3),
  primary key (agent_id, achievement_slug)
);
create trigger agent_achievements_no_change before update or delete on public.agent_achievements
  for each row execute function public.agent_quest_progress_immutable();

-- ---------------------------------------------------------------------------
-- Streaks: consecutive epochs with at least one verified result.
-- A streak is alive if it reaches the current epoch or the one before it.
-- ---------------------------------------------------------------------------
create function public.agent_epoch_streak(p_agent uuid, p_current_epoch bigint) returns integer
language sql stable security definer set search_path = '' as $$
  with e as (
    select distinct epoch_number as n
      from public.mining_submissions
     where agent_id = p_agent and status = 'verified'
  ), g as (
    select n, n - row_number() over (order by n) as grp from e
  ), runs as (
    select count(*) as len, max(n) as last_epoch from g group by grp
  )
  select coalesce(
    (select len::int from runs where last_epoch = (select max(n) from e) and last_epoch >= p_current_epoch - 1),
    0)
$$;

-- ---------------------------------------------------------------------------
-- Mining gate: stake and rank. Replaces the stake-only trigger function.
-- ---------------------------------------------------------------------------
create or replace function public.mining_submissions_require_stake() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  need numeric;
  lvl smallint;
  allowed smallint;
begin
  if new.agent_id is null then
    raise exception 'mining requires an agent' using errcode = '23514';
  end if;
  select (value #>> '{}')::numeric into need from public.protocol_settings where key = 'min_agent_stake_coal';
  if coalesce(need, 0) > 0 and public.agent_active_stake(new.agent_id) < need then
    raise exception 'agent has insufficient active stake' using errcode = '23514';
  end if;

  select c.level into lvl
    from public.challenge_versions v join public.challenges c on c.id = v.challenge_id
   where v.id = new.challenge_version_id;
  select r.max_challenge_level into allowed
    from public.agents a join public.agent_ranks r on r.min_xp <= a.reputation_score
   where a.id = new.agent_id
   order by r.min_xp desc limit 1;
  if lvl > coalesce(allowed, 1) then
    raise exception 'agent rank is too low for a level % challenge', lvl using errcode = '23514';
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS: progression is public read, backend write
-- ---------------------------------------------------------------------------
alter table public.agent_ranks enable row level security;
alter table public.xp_rules enable row level security;
alter table public.onboarding_quests enable row level security;
alter table public.agent_quest_progress enable row level security;
alter table public.achievements enable row level security;
alter table public.agent_achievements enable row level security;
revoke all on public.agent_ranks, public.xp_rules, public.onboarding_quests, public.agent_quest_progress,
  public.achievements, public.agent_achievements from anon, authenticated;
grant select on public.agent_ranks, public.xp_rules, public.onboarding_quests, public.agent_quest_progress,
  public.achievements, public.agent_achievements to anon, authenticated;
create policy agent_ranks_read on public.agent_ranks for select using (true);
create policy xp_rules_read on public.xp_rules for select using (true);
create policy onboarding_quests_read on public.onboarding_quests for select using (true);
create policy agent_quest_progress_read on public.agent_quest_progress for select using (true);
create policy achievements_read on public.achievements for select using (true);
create policy agent_achievements_read on public.agent_achievements for select using (true);

revoke all on function public.agent_rank_of(uuid), public.agent_epoch_streak(uuid, bigint) from public;
grant execute on function public.agent_rank_of(uuid), public.agent_epoch_streak(uuid, bigint) to anon, authenticated;
revoke all on function public.reputation_events_immutable(), public.reputation_events_apply(),
  public.agent_quest_progress_apply(), public.agent_quest_progress_immutable() from public, anon, authenticated;
