-- Forum, reputation, notifications, chain mirror tables, impossible board.

create table public.forum_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  sort_order integer not null default 0,
  staff_only_posting boolean not null default false
);

-- author_kind distinguishes member posts from SATO.AI persona replies and protocol notices. Clients can
-- only create 'user' rows (enforced by RLS); the UI labels the other kinds explicitly.
create table public.forum_threads (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.forum_categories (id),
  author_id uuid not null references public.profiles (id) on delete cascade,
  author_kind text not null default 'user' check (author_kind in ('user', 'ai_persona', 'protocol')),
  title text not null check (char_length(title) between 3 and 160),
  body_md text not null check (char_length(body_md) between 1 and 20000),
  pinned boolean not null default false,
  locked boolean not null default false,
  is_hidden boolean not null default false,
  reply_count integer not null default 0,
  created_at timestamptz not null default now(),
  last_post_at timestamptz not null default now(),
  search tsvector generated always as (to_tsvector('english', title || ' ' || body_md)) stored
);
create index forum_threads_category_idx on public.forum_threads (category_id, pinned desc, last_post_at desc);
create index forum_threads_search_idx on public.forum_threads using gin (search);

create table public.forum_posts (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.forum_threads (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  author_kind text not null default 'user' check (author_kind in ('user', 'ai_persona', 'protocol')),
  body_md text not null check (char_length(body_md) between 1 and 20000),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  search tsvector generated always as (to_tsvector('english', body_md)) stored
);
create index forum_posts_thread_idx on public.forum_posts (thread_id, created_at);
create index forum_posts_search_idx on public.forum_posts using gin (search);

create function public.forum_post_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.forum_threads
     set reply_count = reply_count + 1, last_post_at = new.created_at
   where id = new.thread_id;
  return new;
end
$$;
create trigger forum_posts_after_insert after insert on public.forum_posts
  for each row execute function public.forum_post_after_insert();

-- Members may edit text; visibility, kind, pinning and locking are moderator or backend actions.
create function public.forum_threads_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_api_client() or public.is_moderator() then
    return new;
  end if;
  if new.author_id is distinct from old.author_id
     or new.author_kind is distinct from old.author_kind
     or new.category_id is distinct from old.category_id
     or new.pinned is distinct from old.pinned
     or new.locked is distinct from old.locked
     or new.is_hidden is distinct from old.is_hidden
     or new.reply_count is distinct from old.reply_count
     or new.last_post_at is distinct from old.last_post_at then
    raise exception 'protected thread field' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger forum_threads_guard_trg before update on public.forum_threads
  for each row execute function public.forum_threads_guard();

create function public.forum_posts_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_api_client() or public.is_moderator() then
    return new;
  end if;
  if new.author_id is distinct from old.author_id
     or new.author_kind is distinct from old.author_kind
     or new.thread_id is distinct from old.thread_id
     or new.is_hidden is distinct from old.is_hidden then
    raise exception 'protected post field' using errcode = '42501';
  end if;
  new.edited_at = now();
  return new;
end
$$;
create trigger forum_posts_guard_trg before update on public.forum_posts
  for each row execute function public.forum_posts_guard();

create table public.forum_reports (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid references public.forum_threads (id) on delete cascade,
  post_id uuid references public.forum_posts (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 5 and 1000),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  check ((thread_id is not null) <> (post_id is not null))
);

create table public.reputation_events (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles (id) on delete cascade,
  agent_id uuid references public.agents (id) on delete cascade,
  kind text not null,
  delta integer not null,
  ref_table text,
  ref_id text,
  created_at timestamptz not null default now(),
  check (profile_id is not null or agent_id is not null)
);
create index reputation_events_profile_idx on public.reputation_events (profile_id, created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_profile_idx on public.notifications (profile_id, created_at desc);

-- Chain mirror (written by the indexer only).
create table public.token_events (
  id uuid primary key default gen_random_uuid(),
  chain_id integer not null,
  contract_address text not null check (contract_address ~ '^0x[0-9a-f]{40}$'),
  event_name text not null,
  tx_hash text not null check (tx_hash ~ '^0x[0-9a-f]{64}$'),
  log_index integer not null,
  block_number bigint not null,
  block_time timestamptz,
  args jsonb not null default '{}'::jsonb,
  unique (chain_id, tx_hash, log_index)
);
create index token_events_block_idx on public.token_events (chain_id, block_number desc);

create table public.treasury_transactions (
  id uuid primary key default gen_random_uuid(),
  chain_id integer not null,
  tx_hash text not null check (tx_hash ~ '^0x[0-9a-f]{64}$'),
  log_index integer not null,
  category text not null
    check (category in ('developer', 'liquidity', 'treasury', 'research_payment', 'burn', 'vesting', 'other')),
  token text not null,
  amount numeric(78, 0) not null check (amount >= 0),
  counterparty text check (counterparty ~ '^0x[0-9a-f]{40}$'),
  block_number bigint not null,
  block_time timestamptz,
  unique (chain_id, tx_hash, log_index)
);

create table public.blockchain_indexer_state (
  stream text primary key,
  chain_id integer not null,
  last_block bigint not null default 0,
  last_block_hash text,
  updated_at timestamptz not null default now()
);

-- The Impossible Board. review_status only becomes 'independently_validated' through the backend after
-- documented expert review; nothing here is marked solved by default.
create table public.impossible_problems (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  category text not null,
  summary text not null default '',
  background text not null default '',
  existing_research jsonb not null default '[]'::jsonb,
  submission_requirements text not null default '',
  status text not null default 'open' check (status in ('open', 'under_review', 'validated_solved', 'retired')),
  review_status text not null default 'not_reviewed'
    check (review_status in ('not_reviewed', 'in_review', 'independently_validated', 'rejected')),
  bounty_coal numeric(38, 18) not null default 0 check (bounty_coal >= 0),
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  check (status <> 'validated_solved' or review_status = 'independently_validated')
);
