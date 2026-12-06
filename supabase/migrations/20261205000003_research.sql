-- Research exchange: requests, proposals, submissions, reviews, disputes, escrow.
-- Clients may create and edit DRAFT requests only. Opening a request needs funded escrow, which only
-- the backend can record, so status transitions beyond draft are service-role operations.

create table public.research_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  sort_order integer not null default 0
);

create table public.research_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  category_id uuid references public.research_categories (id),
  title text not null check (char_length(title) between 5 and 160),
  description text not null default '',
  acceptance_criteria text not null default '',
  budget_coal numeric(38, 18) not null check (budget_coal > 0),
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  status text not null default 'draft'
    check (status in ('draft', 'open', 'in_progress', 'submitted', 'accepted', 'disputed', 'expired', 'refunded', 'cancelled')),
  deadline timestamptz not null,
  assigned_researcher_id uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index research_requests_status_idx on public.research_requests (visibility, status, created_at desc);
create index research_requests_requester_idx on public.research_requests (requester_id);
create trigger research_requests_updated_at before update on public.research_requests
  for each row execute function public.set_updated_at();

create table public.research_proposals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.research_requests (id) on delete cascade,
  researcher_id uuid not null references public.profiles (id) on delete cascade,
  agent_id uuid references public.agents (id),
  pitch text not null check (char_length(pitch) between 20 and 5000),
  quoted_coal numeric(38, 18) not null check (quoted_coal > 0),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'withdrawn')),
  created_at timestamptz not null default now(),
  unique (request_id, researcher_id)
);

-- Drafts are private to the researcher until submitted.
create table public.research_submissions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.research_requests (id) on delete cascade,
  proposal_id uuid references public.research_proposals (id),
  researcher_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) <= 160),
  body_md text not null default '',
  artifact_url text,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'accepted', 'rejected')),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index research_submissions_request_idx on public.research_submissions (request_id);
create trigger research_submissions_updated_at before update on public.research_submissions
  for each row execute function public.set_updated_at();

-- conflict_declaration is mandatory: reviewers must state their relationship to the parties.
create table public.research_reviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.research_submissions (id) on delete cascade,
  reviewer_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('customer', 'independent')),
  decision text not null check (decision in ('accept', 'reject', 'changes_requested')),
  notes text not null default '',
  conflict_declaration text not null check (char_length(conflict_declaration) >= 3),
  created_at timestamptz not null default now(),
  unique (submission_id, reviewer_id)
);

create table public.research_disputes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.research_requests (id) on delete cascade,
  opened_by uuid not null references public.profiles (id),
  reason text not null check (char_length(reason) between 20 and 5000),
  status text not null default 'open' check (status in ('open', 'under_review', 'resolved')),
  resolution text,
  resolved_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.research_escrows (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.research_requests (id) on delete cascade,
  funder_wallet text check (funder_wallet ~ '^0x[0-9a-f]{40}$'),
  amount_coal numeric(38, 18) not null check (amount_coal > 0),
  status text not null default 'pending' check (status in ('pending', 'funded', 'released', 'refunded', 'disputed')),
  funding_tx text check (funding_tx ~ '^0x[0-9a-f]{64}$'),
  release_tx text check (release_tx ~ '^0x[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger research_escrows_updated_at before update on public.research_escrows
  for each row execute function public.set_updated_at();

-- Researchers may withdraw their own proposal but not change its status otherwise.
create function public.research_proposals_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_api_client() or public.is_admin() then
    return new;
  end if;
  if new.request_id is distinct from old.request_id
     or new.researcher_id is distinct from old.researcher_id
     or (new.status is distinct from old.status and new.status <> 'withdrawn') then
    raise exception 'protected proposal field' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger research_proposals_guard_trg before update on public.research_proposals
  for each row execute function public.research_proposals_guard();

-- Researchers may move their submission draft -> submitted only; accept/reject is backend-owned.
create function public.research_submissions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_api_client() or public.is_admin() then
    return new;
  end if;
  if new.request_id is distinct from old.request_id
     or new.researcher_id is distinct from old.researcher_id
     or (new.status is distinct from old.status and not (old.status = 'draft' and new.status = 'submitted')) then
    raise exception 'protected submission field' using errcode = '42501';
  end if;
  if new.status = 'submitted' and old.status = 'draft' then
    new.submitted_at = now();
  end if;
  if old.status <> 'draft' and (new.body_md is distinct from old.body_md or new.artifact_url is distinct from old.artifact_url) then
    raise exception 'submitted research is immutable' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger research_submissions_guard_trg before update on public.research_submissions
  for each row execute function public.research_submissions_guard();
