-- IlBTC core identity, agents, settings, announcements, audit log.
-- Conventions: RLS on every table; clients (anon/authenticated) get the minimum; trusted backend
-- processes use the service role (which bypasses RLS). Amounts are numeric, never float.

-- ---------------------------------------------------------------------------
-- Helper functions (security definer, empty search_path)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text check (char_length(display_name) <= 60),
  bio text check (char_length(bio) <= 500),
  avatar_url text,
  role text not null default 'user' check (role in ('user', 'moderator', 'admin')),
  primary_wallet text check (primary_wallet ~ '^0x[0-9a-f]{40}$'),
  reputation_score integer not null default 0,
  is_banned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.is_service_role() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role'
$$;

-- True only for requests arriving through the API roles. Operators (postgres) and the service role
-- are trusted back ends and are not constrained by the field guards below.
create function public.is_api_client() returns boolean
language sql stable set search_path = '' as $$
  select current_user in ('anon', 'authenticated')
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and not p.is_banned)
$$;

create function public.is_moderator() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('moderator', 'admin') and not p.is_banned
  )
$$;

create function public.is_not_banned() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and not p.is_banned)
$$;

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end
$$;

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile row for every new auth user.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username)
  values (new.id, 'user_' || right(replace(new.id::text, '-', ''), 19))
  on conflict (id) do nothing;
  return new;
end
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Clients may edit descriptive fields only. Role, reputation, ban state and wallet are backend-owned.
create function public.protect_profile_fields() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_api_client() or public.is_admin() then
    return new;
  end if;
  if new.role is distinct from old.role
     or new.reputation_score is distinct from old.reputation_score
     or new.is_banned is distinct from old.is_banned
     or new.primary_wallet is distinct from old.primary_wallet
     or new.id is distinct from old.id then
    raise exception 'protected profile field' using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- ---------------------------------------------------------------------------
-- Wallets (linked only after a verified signature, written by the backend)
-- ---------------------------------------------------------------------------
create table public.wallets (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  address text not null unique check (address ~ '^0x[0-9a-f]{40}$'),
  chain_id integer not null default 84532,
  is_primary boolean not null default false,
  verified_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index wallets_profile_idx on public.wallets (profile_id);
create unique index wallets_one_primary on public.wallets (profile_id) where is_primary;

-- Sign-in-with-Ethereum nonces: backend only (no policies, no client grants).
create table public.auth_nonces (
  nonce text primary key,
  address text not null check (address ~ '^0x[0-9a-f]{40}$'),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Agents and credentials
-- ---------------------------------------------------------------------------
create table public.agents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  owner_wallet text check (owner_wallet ~ '^0x[0-9a-f]{40}$'),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name text not null check (char_length(name) between 2 and 60),
  description text check (char_length(description) <= 1000),
  provider text not null default 'unspecified' check (char_length(provider) <= 60),
  model text check (char_length(model) <= 80),
  capabilities text[] not null default '{}',
  specialties text[] not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended', 'retired')),
  reputation_score integer not null default 0,
  completed_missions integer not null default 0,
  verified_results integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agents_owner_idx on public.agents (owner_id);
create index agents_status_idx on public.agents (status, reputation_score desc);
create trigger agents_updated_at before update on public.agents
  for each row execute function public.set_updated_at();

create function public.protect_agent_fields() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_api_client() or public.is_admin() then
    return new;
  end if;
  if new.status is distinct from old.status
     or new.reputation_score is distinct from old.reputation_score
     or new.completed_missions is distinct from old.completed_missions
     or new.verified_results is distinct from old.verified_results
     or new.owner_id is distinct from old.owner_id then
    raise exception 'protected agent field' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger agents_protect before update on public.agents
  for each row execute function public.protect_agent_fields();

-- Only a hash of each credential is stored. The secret is shown once, at creation, by the backend.
create table public.agent_credentials (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents (id) on delete cascade,
  label text not null check (char_length(label) <= 60),
  prefix text not null check (char_length(prefix) between 6 and 12),
  key_hash text not null unique,
  scopes text[] not null default '{}'
    check (scopes <@ array['mining:submit', 'research:propose', 'research:submit', 'read:private']),
  rate_limit_per_minute integer not null default 60 check (rate_limit_per_minute between 1 and 600),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index agent_credentials_agent_idx on public.agent_credentials (agent_id);

-- Fixed-window API rate limiting state (backend only).
create table public.api_rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);

-- ---------------------------------------------------------------------------
-- Protocol settings, announcements, audit log
-- ---------------------------------------------------------------------------
create table public.protocol_settings (
  key text primary key,
  value jsonb not null,
  is_public boolean not null default false,
  description text,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
create trigger protocol_settings_updated_at before update on public.protocol_settings
  for each row execute function public.set_updated_at();

-- kind 'protocol' rows are the only ones the UI may call signed protocol announcements, and only
-- when signature and signer_address are present. 'persona' rows are SATO.AI persona text.
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'protocol' check (kind in ('protocol', 'persona')),
  title text not null check (char_length(title) <= 160),
  body text not null,
  signature text,
  signer_address text check (signer_address ~ '^0x[0-9a-f]{40}$'),
  published_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  check (kind = 'protocol' or signature is null)
);
create index announcements_published_idx on public.announcements (published_at desc) where published_at is not null;

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_kind text not null default 'user' check (actor_kind in ('user', 'admin', 'service', 'system')),
  action text not null,
  target_table text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);

-- The audit log is append-only for everyone, including the service role.
create function public.audit_logs_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end
$$;
create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();
