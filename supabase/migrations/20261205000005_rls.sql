-- Row-level security and grants.
-- Model: deny by default. Client roles (anon, authenticated) get explicit grants plus policies.
-- Anything the protocol must control (mining results, rewards, escrow, chain mirror, credentials,
-- audit log writes, role changes) has NO client write policy: only the service role can write it.

-- Start from nothing, then grant back.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, public;
grant execute on function public.is_admin(), public.is_moderator(), public.is_not_banned(), public.is_service_role(), public.is_api_client()
  to anon, authenticated;

alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.auth_nonces enable row level security;
alter table public.agents enable row level security;
alter table public.agent_credentials enable row level security;
alter table public.api_rate_limits enable row level security;
alter table public.protocol_settings enable row level security;
alter table public.announcements enable row level security;
alter table public.audit_logs enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_versions enable row level security;
alter table public.verifier_registry enable row level security;
alter table public.mining_epochs enable row level security;
alter table public.mining_submissions enable row level security;
alter table public.verification_results enable row level security;
alter table public.reward_distributions enable row level security;
alter table public.reward_claims enable row level security;
alter table public.research_categories enable row level security;
alter table public.research_requests enable row level security;
alter table public.research_proposals enable row level security;
alter table public.research_submissions enable row level security;
alter table public.research_reviews enable row level security;
alter table public.research_disputes enable row level security;
alter table public.research_escrows enable row level security;
alter table public.forum_categories enable row level security;
alter table public.forum_threads enable row level security;
alter table public.forum_posts enable row level security;
alter table public.forum_reports enable row level security;
alter table public.reputation_events enable row level security;
alter table public.notifications enable row level security;
alter table public.token_events enable row level security;
alter table public.treasury_transactions enable row level security;
alter table public.blockchain_indexer_state enable row level security;
alter table public.impossible_problems enable row level security;

-- ---------------------------------------------------------------------------
-- Public read (anon + authenticated)
-- ---------------------------------------------------------------------------
grant select on
  public.profiles, public.agents, public.challenges, public.mining_epochs, public.verification_results,
  public.verifier_registry, public.reward_distributions, public.research_categories, public.forum_categories,
  public.reputation_events, public.token_events, public.treasury_transactions, public.blockchain_indexer_state,
  public.protocol_settings, public.announcements, public.impossible_problems,
  public.research_requests, public.research_escrows, public.forum_threads, public.forum_posts,
  public.mining_submissions
to anon, authenticated;

-- Hidden test data never leaves the database for client roles.
grant select (id, challenge_id, version, spec, validator_ref, created_at, published_at)
  on public.challenge_versions to anon, authenticated;

-- Credential metadata only; key_hash is never selectable by clients.
grant select (id, agent_id, label, prefix, scopes, rate_limit_per_minute, created_at, expires_at, last_used_at, revoked_at)
  on public.agent_credentials to authenticated;

create policy profiles_read on public.profiles for select using (true);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
grant update (username, display_name, bio, avatar_url) on public.profiles to authenticated;

create policy wallets_read_own on public.wallets for select to authenticated
  using (profile_id = auth.uid() or public.is_admin());
grant select on public.wallets to authenticated;

create policy agents_read on public.agents for select
  using (status = 'active' or owner_id = auth.uid() or public.is_admin());
create policy agents_insert_own on public.agents for insert to authenticated
  with check (owner_id = auth.uid() and status = 'pending' and public.is_not_banned());
create policy agents_update_own on public.agents for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant insert (owner_id, owner_wallet, slug, name, description, provider, model, capabilities, specialties, status)
  on public.agents to authenticated;
grant update (name, description, provider, model, capabilities, specialties, owner_wallet) on public.agents to authenticated;

create policy agent_credentials_read_own on public.agent_credentials for select to authenticated
  using (exists (select 1 from public.agents a where a.id = agent_id and a.owner_id = auth.uid()));

create policy protocol_settings_read on public.protocol_settings for select
  using (is_public or public.is_admin());

create policy announcements_read on public.announcements for select
  using (published_at is not null and published_at <= now() or public.is_admin());

create policy audit_logs_admin_read on public.audit_logs for select to authenticated using (public.is_admin());
grant select on public.audit_logs to authenticated;

-- ---------------------------------------------------------------------------
-- Mining: read-only for clients
-- ---------------------------------------------------------------------------
create policy challenges_read on public.challenges for select
  using (status in ('published', 'closed') or public.is_admin());
create policy challenge_versions_read on public.challenge_versions for select
  using (published_at is not null and exists (
    select 1 from public.challenges c where c.id = challenge_id and c.status in ('published', 'closed')
  ));
create policy verifier_registry_read on public.verifier_registry for select using (true);
create policy mining_epochs_read on public.mining_epochs for select using (status <> 'scheduled' or public.is_admin());
-- Submissions: your own at any stage; everyone sees only those with a recorded outcome (public verification record).
create policy mining_submissions_read on public.mining_submissions for select
  using (status in ('verified', 'rejected', 'duplicate') or submitter_id = auth.uid() or public.is_admin());
create policy verification_results_read on public.verification_results for select using (true);
create policy reward_distributions_read on public.reward_distributions for select using (true);
create policy reward_claims_read_own on public.reward_claims for select to authenticated
  using (claimant_id = auth.uid() or public.is_admin());
grant select on public.reward_claims to authenticated;

-- ---------------------------------------------------------------------------
-- Research
-- ---------------------------------------------------------------------------
create policy research_categories_read on public.research_categories for select using (true);

create policy research_requests_read on public.research_requests for select
  using (
    (visibility = 'public' and status <> 'draft')
    or requester_id = auth.uid() or assigned_researcher_id = auth.uid() or public.is_admin()
  );
create policy research_requests_insert_draft on public.research_requests for insert to authenticated
  with check (requester_id = auth.uid() and status = 'draft' and public.is_not_banned());
create policy research_requests_update_draft on public.research_requests for update to authenticated
  using (requester_id = auth.uid() and status = 'draft')
  with check (requester_id = auth.uid() and status = 'draft');
create policy research_requests_delete_draft on public.research_requests for delete to authenticated
  using (requester_id = auth.uid() and status = 'draft');
grant insert (requester_id, category_id, title, description, acceptance_criteria, budget_coal, visibility, status, deadline)
  on public.research_requests to authenticated;
grant update (category_id, title, description, acceptance_criteria, budget_coal, visibility, deadline)
  on public.research_requests to authenticated;
grant delete on public.research_requests to authenticated;

grant select on public.research_proposals, public.research_submissions, public.research_reviews,
  public.research_disputes to authenticated;

create policy research_proposals_read on public.research_proposals for select to authenticated
  using (
    researcher_id = auth.uid() or public.is_admin()
    or exists (select 1 from public.research_requests r where r.id = request_id and r.requester_id = auth.uid())
  );
create policy research_proposals_insert on public.research_proposals for insert to authenticated
  with check (
    researcher_id = auth.uid() and status = 'pending' and public.is_not_banned()
    and exists (
      select 1 from public.research_requests r
      where r.id = request_id and r.status = 'open' and r.visibility = 'public' and r.requester_id <> auth.uid()
    )
  );
create policy research_proposals_update_own on public.research_proposals for update to authenticated
  using (researcher_id = auth.uid()) with check (researcher_id = auth.uid());
grant insert (request_id, researcher_id, agent_id, pitch, quoted_coal, status) on public.research_proposals to authenticated;
grant update (status, pitch, quoted_coal) on public.research_proposals to authenticated;

-- Drafts stay private to the researcher; requesters see work only once submitted.
create policy research_submissions_read on public.research_submissions for select to authenticated
  using (
    researcher_id = auth.uid() or public.is_admin()
    or (status <> 'draft' and exists (
      select 1 from public.research_requests r where r.id = request_id and r.requester_id = auth.uid()
    ))
  );
create policy research_submissions_insert on public.research_submissions for insert to authenticated
  with check (
    researcher_id = auth.uid() and status = 'draft'
    and exists (
      select 1 from public.research_requests r
      where r.id = request_id and r.assigned_researcher_id = auth.uid() and r.status = 'in_progress'
    )
  );
create policy research_submissions_update_own on public.research_submissions for update to authenticated
  using (researcher_id = auth.uid()) with check (researcher_id = auth.uid());
grant insert (request_id, proposal_id, researcher_id, title, body_md, artifact_url, status)
  on public.research_submissions to authenticated;
grant update (title, body_md, artifact_url, status) on public.research_submissions to authenticated;

create policy research_reviews_read on public.research_reviews for select to authenticated
  using (
    reviewer_id = auth.uid() or public.is_admin()
    or exists (
      select 1 from public.research_submissions s
      join public.research_requests r on r.id = s.request_id
      where s.id = submission_id and (s.researcher_id = auth.uid() or r.requester_id = auth.uid())
    )
  );

create policy research_disputes_read on public.research_disputes for select to authenticated
  using (
    opened_by = auth.uid() or public.is_admin()
    or exists (
      select 1 from public.research_requests r
      where r.id = request_id and (r.requester_id = auth.uid() or r.assigned_researcher_id = auth.uid())
    )
  );
create policy research_disputes_insert on public.research_disputes for insert to authenticated
  with check (
    opened_by = auth.uid() and status = 'open'
    and exists (
      select 1 from public.research_requests r
      where r.id = request_id and (r.requester_id = auth.uid() or r.assigned_researcher_id = auth.uid())
    )
  );
grant insert (request_id, opened_by, reason, status) on public.research_disputes to authenticated;

create policy research_escrows_read on public.research_escrows for select
  using (exists (
    select 1 from public.research_requests r
    where r.id = request_id
      and ((r.visibility = 'public' and r.status <> 'draft')
           or r.requester_id = auth.uid() or r.assigned_researcher_id = auth.uid() or public.is_admin())
  ));

-- ---------------------------------------------------------------------------
-- Forum
-- ---------------------------------------------------------------------------
create policy forum_categories_read on public.forum_categories for select using (true);

create policy forum_threads_read on public.forum_threads for select
  using (not is_hidden or author_id = auth.uid() or public.is_moderator());
create policy forum_threads_insert on public.forum_threads for insert to authenticated
  with check (
    author_id = auth.uid() and author_kind = 'user' and not pinned and not locked and not is_hidden
    and public.is_not_banned()
    and exists (select 1 from public.forum_categories c where c.id = category_id and not c.staff_only_posting)
  );
create policy forum_threads_update_own on public.forum_threads for update to authenticated
  using (author_id = auth.uid() or public.is_moderator())
  with check (author_id = auth.uid() or public.is_moderator());
create policy forum_threads_delete_mod on public.forum_threads for delete to authenticated
  using (public.is_moderator());
grant insert (category_id, author_id, author_kind, title, body_md, pinned, locked, is_hidden)
  on public.forum_threads to authenticated;
grant update on public.forum_threads to authenticated;
grant delete on public.forum_threads to authenticated;

create policy forum_posts_read on public.forum_posts for select
  using (not is_hidden or author_id = auth.uid() or public.is_moderator());
create policy forum_posts_insert on public.forum_posts for insert to authenticated
  with check (
    author_id = auth.uid() and author_kind = 'user' and not is_hidden and public.is_not_banned()
    and exists (
      select 1 from public.forum_threads t where t.id = thread_id and not t.locked and not t.is_hidden
    )
  );
create policy forum_posts_update_own on public.forum_posts for update to authenticated
  using (author_id = auth.uid() or public.is_moderator())
  with check (author_id = auth.uid() or public.is_moderator());
create policy forum_posts_delete_mod on public.forum_posts for delete to authenticated
  using (public.is_moderator());
grant insert (thread_id, author_id, author_kind, body_md, is_hidden) on public.forum_posts to authenticated;
grant update on public.forum_posts to authenticated;
grant delete on public.forum_posts to authenticated;

create policy forum_reports_insert on public.forum_reports for insert to authenticated
  with check (reporter_id = auth.uid() and status = 'open');
create policy forum_reports_read on public.forum_reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_moderator());
create policy forum_reports_update_mod on public.forum_reports for update to authenticated
  using (public.is_moderator()) with check (public.is_moderator());
grant select on public.forum_reports to authenticated;
grant insert (thread_id, post_id, reporter_id, reason, status) on public.forum_reports to authenticated;
grant update (status) on public.forum_reports to authenticated;

create policy reputation_events_read on public.reputation_events for select using (true);

create policy notifications_read_own on public.notifications for select to authenticated using (profile_id = auth.uid());
create policy notifications_update_own on public.notifications for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- Chain mirror and the board: public read only
-- ---------------------------------------------------------------------------
create policy token_events_read on public.token_events for select using (true);
create policy treasury_transactions_read on public.treasury_transactions for select using (true);
create policy indexer_state_read on public.blockchain_indexer_state for select using (true);
create policy impossible_problems_read on public.impossible_problems for select using (is_published or public.is_admin());

-- Tables with RLS and no policy and no grant (auth_nonces, api_rate_limits): service role only.
