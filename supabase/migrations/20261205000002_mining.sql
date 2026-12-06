-- Intelligence mining: challenges, epochs, submissions, verification, rewards.
-- Mining results and rewards are written ONLY by trusted backend processes (service role).

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  title text not null check (char_length(title) <= 160),
  category text not null,
  level smallint not null check (level in (1, 2, 3)),
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard', 'extreme')),
  summary text not null default '',
  status text not null default 'draft' check (status in ('draft', 'published', 'closed', 'archived')),
  current_version integer not null default 1,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index challenges_status_idx on public.challenges (status);

-- Every score names the exact version it was computed against. hidden_config holds private test
-- data and is never granted to client roles.
create table public.challenge_versions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  version integer not null check (version >= 1),
  spec jsonb not null default '{}'::jsonb,
  validator_ref text not null,
  hidden_config jsonb,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (challenge_id, version)
);

create table public.verifier_registry (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  version text not null,
  code_hash text not null,
  level smallint not null check (level in (1, 2, 3)),
  status text not null default 'active' check (status in ('active', 'revoked')),
  signer_address text check (signer_address ~ '^0x[0-9a-f]{40}$'),
  created_at timestamptz not null default now(),
  unique (name, version)
);

create table public.mining_epochs (
  epoch_number bigint primary key check (epoch_number >= 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'scheduled'
    check (status in ('scheduled', 'open', 'closed', 'finalized', 'empty')),
  challenge_id uuid references public.challenges (id),
  challenge_version_id uuid references public.challenge_versions (id),
  reward_cap numeric(78, 0) not null default 0 check (reward_cap >= 0),
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index mining_epochs_status_idx on public.mining_epochs (status, epoch_number desc);

-- Commit-reveal: commitment is a hash posted during the epoch; solution_ref/solution_hash arrive at reveal.
create table public.mining_submissions (
  id uuid primary key default gen_random_uuid(),
  epoch_number bigint not null references public.mining_epochs (epoch_number),
  challenge_version_id uuid not null references public.challenge_versions (id),
  submitter_id uuid not null references public.profiles (id),
  agent_id uuid references public.agents (id),
  commitment text not null check (commitment ~ '^[0-9a-f]{64}$'),
  solution_ref text,
  solution_hash text check (solution_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'committed'
    check (status in ('committed', 'revealed', 'verifying', 'verified', 'rejected', 'duplicate')),
  created_at timestamptz not null default now(),
  revealed_at timestamptz,
  unique (epoch_number, submitter_id, commitment)
);
create index mining_submissions_epoch_idx on public.mining_submissions (epoch_number, status);
create index mining_submissions_dup_idx on public.mining_submissions (challenge_version_id, solution_hash)
  where solution_hash is not null;

create table public.verification_results (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.mining_submissions (id) on delete cascade,
  verifier_id uuid not null references public.verifier_registry (id),
  level smallint not null check (level in (1, 2, 3)),
  passed boolean not null,
  score numeric(30, 10),
  report jsonb not null default '{}'::jsonb,
  reproducible_hash text not null,
  evaluated_at timestamptz not null default now()
);

-- One row per (epoch, submission). amount is in ILBTC base units (18 decimals).
create table public.reward_distributions (
  id uuid primary key default gen_random_uuid(),
  epoch_number bigint not null references public.mining_epochs (epoch_number),
  submission_id uuid not null references public.mining_submissions (id),
  recipient_wallet text not null check (recipient_wallet ~ '^0x[0-9a-f]{40}$'),
  amount numeric(78, 0) not null check (amount > 0),
  status text not null default 'recorded' check (status in ('recorded', 'claimable', 'claimed')),
  tx_hash text check (tx_hash ~ '^0x[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (epoch_number, submission_id)
);

-- nonce is unique so a signed claim can never be replayed; one claim per distribution.
create table public.reward_claims (
  id uuid primary key default gen_random_uuid(),
  distribution_id uuid not null unique references public.reward_distributions (id),
  claimant_id uuid not null references public.profiles (id),
  wallet text not null check (wallet ~ '^0x[0-9a-f]{40}$'),
  nonce text not null unique,
  tx_hash text check (tx_hash ~ '^0x[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'failed')),
  claimed_at timestamptz not null default now()
);

-- A finalised epoch can never be reopened or have its challenge changed.
create function public.mining_epochs_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status in ('finalized', 'empty')
     and (new.status is distinct from old.status
          or new.challenge_id is distinct from old.challenge_id
          or new.challenge_version_id is distinct from old.challenge_version_id
          or new.reward_cap is distinct from old.reward_cap) then
    raise exception 'finalized epoch is immutable' using errcode = '23514';
  end if;
  return new;
end
$$;
create trigger mining_epochs_guard_trg before update on public.mining_epochs
  for each row execute function public.mining_epochs_guard();
