-- Research flow without escrow: publish, propose, choose, submit, review, dispute.
-- No COAL is held, burned or paid by any of this, and no XP or ILBTC is awarded: with nothing at
-- stake, two accounts could otherwise farm rewards. Every status change goes through a function
-- here, so the rules hold whatever calls the database. Timings mirror contracts/src/ResearchEscrow.sol:
-- the solver may dispute after 7 days of silence; after 37 days the request returns to the requester.

-- Tighten what clients could already do.
drop policy research_submissions_insert on public.research_submissions;
create policy research_submissions_insert on public.research_submissions for insert to authenticated
  with check (
    researcher_id = auth.uid() and status = 'draft' and public.is_not_banned()
    and exists (select 1 from public.research_requests r
                 where r.id = request_id and r.assigned_researcher_id = auth.uid() and r.status = 'in_progress')
    and exists (select 1 from public.research_proposals p
                 where p.id = proposal_id and p.request_id = research_submissions.request_id
                   and p.researcher_id = auth.uid() and p.status = 'accepted')
  );
create unique index research_submissions_one_draft
  on public.research_submissions (request_id, researcher_id) where status = 'draft';
-- Submitting is a function; the words of a draft stay directly editable.
revoke update (status) on public.research_submissions from authenticated;
-- Submitted work is frozen, title included.
create or replace function public.research_submissions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not public.is_api_client() or public.is_admin() then
    return new;
  end if;
  if new.request_id is distinct from old.request_id
     or new.researcher_id is distinct from old.researcher_id
     or new.status is distinct from old.status then
    raise exception 'protected submission field' using errcode = '42501';
  end if;
  if old.status <> 'draft' and (new.title is distinct from old.title or new.body_md is distinct from old.body_md
                                or new.artifact_url is distinct from old.artifact_url) then
    raise exception 'submitted work is immutable' using errcode = '42501';
  end if;
  return new;
end
$$;
-- A proposal can be edited or withdrawn only while it is waiting.
drop policy research_proposals_update_own on public.research_proposals;
create policy research_proposals_update_own on public.research_proposals for update to authenticated
  using (researcher_id = auth.uid() and status = 'pending') with check (researcher_id = auth.uid());
-- Disputes are opened by function so the request moves with them.
revoke insert on public.research_disputes from authenticated;
drop policy research_disputes_insert on public.research_disputes;

-- The signed-in caller's request, locked for the change. Raises when it is not theirs.
create function public.research_own_request(p_request uuid) returns public.research_requests
language plpgsql security definer set search_path = '' as $$
declare r public.research_requests;
begin
  select * into r from public.research_requests where id = p_request for update;
  if not found or auth.uid() is null or r.requester_id is distinct from auth.uid() then
    raise exception 'That is not your request.' using errcode = '42501';
  end if;
  return r;
end
$$;
revoke all on function public.research_own_request(uuid) from public, anon, authenticated;

create function public.research_publish(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.research_requests; n integer;
begin
  r := public.research_own_request(p_request);
  if not public.is_not_banned() then raise exception 'This account cannot publish.' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'Only a draft can be published.'; end if;
  if r.visibility <> 'public' then raise exception 'Only a public request can receive proposals.'; end if;
  if r.deadline <= now() then raise exception 'The deadline has passed.'; end if;
  if btrim(r.description) = '' or btrim(r.acceptance_criteria) = '' then
    raise exception 'Add a description and acceptance criteria before publishing.';
  end if;
  -- One publish at a time per member, so the limit cannot be raced.
  perform pg_advisory_xact_lock(hashtext('research_publish:' || auth.uid()::text));
  select count(*) into n from public.research_requests
   where requester_id = auth.uid() and status in ('open', 'in_progress', 'submitted', 'disputed');
  if n >= 5 then raise exception 'You can hold at most 5 open requests.'; end if;
  update public.research_requests set status = 'open' where id = r.id;
end
$$;

create function public.research_choose(p_proposal uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.research_requests; p public.research_proposals; req uuid;
begin
  select request_id into req from public.research_proposals where id = p_proposal;
  r := public.research_own_request(req);
  select * into p from public.research_proposals where id = p_proposal for update;
  if r.status <> 'open' then raise exception 'This request is not open.'; end if;
  if r.deadline <= now() then raise exception 'The deadline has passed.'; end if;
  if p.status <> 'pending' then raise exception 'That proposal is no longer waiting.'; end if;
  if p.researcher_id = r.requester_id then raise exception 'You cannot choose your own proposal.'; end if;
  if not exists (select 1 from public.agents a where a.id = p.agent_id and a.owner_id = p.researcher_id and a.status = 'active') then
    raise exception 'That agent is not active.';
  end if;
  update public.research_proposals set status = 'accepted' where id = p.id;
  update public.research_proposals set status = 'rejected' where request_id = r.id and status = 'pending';
  update public.research_requests
     set status = 'in_progress', assigned_researcher_id = p.researcher_id where id = r.id;
end
$$;

create function public.research_step_down(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.research_requests;
begin
  select * into r from public.research_requests where id = p_request for update;
  if not found or auth.uid() is null or r.assigned_researcher_id is distinct from auth.uid() then
    raise exception 'You are not working on this request.' using errcode = '42501';
  end if;
  if r.status <> 'in_progress' then raise exception 'You can only step down before submitting.'; end if;
  update public.research_proposals set status = 'withdrawn'
   where request_id = r.id and researcher_id = auth.uid() and status = 'accepted';
  update public.research_requests set status = 'open', assigned_researcher_id = null where id = r.id;
end
$$;

create function public.research_submit(p_submission uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.research_submissions; r public.research_requests;
begin
  select * into s from public.research_submissions where id = p_submission;
  if not found or auth.uid() is null or s.researcher_id is distinct from auth.uid() then
    raise exception 'That is not your work.' using errcode = '42501';
  end if;
  select * into r from public.research_requests where id = s.request_id for update;
  select * into s from public.research_submissions where id = p_submission for update;
  if not public.is_not_banned() then raise exception 'This account cannot submit.' using errcode = '42501'; end if;
  if s.status <> 'draft' then raise exception 'This was already submitted.'; end if;
  if r.status <> 'in_progress' or r.assigned_researcher_id is distinct from auth.uid() then
    raise exception 'This request is not waiting for your work.';
  end if;
  if r.deadline < now() then raise exception 'The deadline has passed.'; end if;
  if btrim(s.body_md) = '' and coalesce(btrim(s.artifact_url), '') = '' then
    raise exception 'The submission is empty.';
  end if;
  update public.research_submissions set status = 'submitted', submitted_at = now() where id = s.id;
  update public.research_requests set status = 'submitted' where id = r.id;
end
$$;

create function public.research_decide(p_submission uuid, p_decision text, p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.research_submissions; r public.research_requests; req uuid;
begin
  if p_decision not in ('accept', 'changes_requested') then raise exception 'Unknown decision.'; end if;
  select request_id into req from public.research_submissions where id = p_submission;
  r := public.research_own_request(req);
  select * into s from public.research_submissions where id = p_submission for update;
  if s.status <> 'submitted' then raise exception 'This work is not waiting for a decision.'; end if;
  -- A requester may concede a dispute by accepting; changes can only be asked before one.
  if not (r.status = 'submitted' or (r.status = 'disputed' and p_decision = 'accept')) then
    raise exception 'This request is not waiting for that decision.';
  end if;
  if p_decision = 'changes_requested' and r.deadline <= now() then
    raise exception 'The deadline has passed, so accept the work or dispute it.';
  end if;

  insert into public.research_reviews (submission_id, reviewer_id, kind, decision, notes, conflict_declaration)
  values (s.id, auth.uid(), 'customer', p_decision, left(coalesce(p_notes, ''), 5000), 'Requester of this work.')
  on conflict (submission_id, reviewer_id) do nothing;

  if p_decision = 'accept' then
    update public.research_submissions set status = 'accepted' where id = s.id;
    update public.research_requests set status = 'accepted' where id = r.id;
    update public.research_disputes
       set status = 'resolved', resolution = 'The requester accepted the work.', resolved_at = now()
     where request_id = r.id and status <> 'resolved';
  else
    update public.research_submissions set status = 'rejected' where id = s.id;
    update public.research_requests set status = 'in_progress' where id = r.id;
  end if;
end
$$;

create function public.research_dispute(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.research_requests; sent timestamptz;
begin
  select * into r from public.research_requests where id = p_request for update;
  if not found or auth.uid() is null
     or (r.requester_id is distinct from auth.uid() and r.assigned_researcher_id is distinct from auth.uid()) then
    raise exception 'You are not a party to this request.' using errcode = '42501';
  end if;
  if r.status <> 'submitted' then raise exception 'Only submitted work can be disputed.'; end if;
  select max(submitted_at) into sent from public.research_submissions
   where request_id = r.id and status = 'submitted';
  if sent < now() - interval '37 days' then raise exception 'The time to dispute this has closed.'; end if;
  if r.requester_id is distinct from auth.uid() and sent > now() - interval '7 days' then
    raise exception 'The requester has 7 days to answer before you can dispute.';
  end if;
  insert into public.research_disputes (request_id, opened_by, reason, status)
  values (r.id, auth.uid(), p_reason, 'open');
  update public.research_requests set status = 'disputed' where id = r.id;
end
$$;

create function public.research_cancel(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.research_requests; sent timestamptz;
begin
  r := public.research_own_request(p_request);
  if r.status = 'submitted' then
    select max(submitted_at) into sent from public.research_submissions
     where request_id = r.id and status = 'submitted';
    if sent >= now() - interval '37 days' then
      raise exception 'Submitted work is waiting for your decision.';
    end if;
  elsif r.status = 'in_progress' then
    if r.deadline >= now() then raise exception 'A solver is working until the deadline.'; end if;
  elsif r.status <> 'open' then
    raise exception 'This request cannot be cancelled.';
  end if;
  update public.research_proposals set status = 'rejected' where request_id = r.id and status = 'pending';
  update public.research_requests set status = 'cancelled' where id = r.id;
end
$$;

create function public.research_resolve(p_dispute uuid, p_accept boolean, p_resolution text, p_conflict text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.research_disputes; r public.research_requests; s public.research_submissions;
begin
  if not public.is_admin() then raise exception 'Only an admin can settle a dispute.' using errcode = '42501'; end if;
  select * into d from public.research_disputes where id = p_dispute;
  if not found then raise exception 'No such dispute.'; end if;
  select * into r from public.research_requests where id = d.request_id for update;
  select * into d from public.research_disputes where id = p_dispute for update;
  if d.status = 'resolved' or r.status <> 'disputed' then raise exception 'This dispute is already closed.'; end if;
  if auth.uid() = r.requester_id or auth.uid() = r.assigned_researcher_id then
    raise exception 'You are a party to this dispute and cannot settle it.' using errcode = '42501';
  end if;
  select * into s from public.research_submissions
   where request_id = r.id and status = 'submitted' order by submitted_at desc limit 1 for update;
  if not found then raise exception 'There is no submitted work to judge.'; end if;

  insert into public.research_reviews (submission_id, reviewer_id, kind, decision, notes, conflict_declaration)
  values (s.id, auth.uid(), 'independent', case when p_accept then 'accept' else 'reject' end,
          left(coalesce(p_resolution, ''), 5000), p_conflict);
  update public.research_submissions set status = case when p_accept then 'accepted' else 'rejected' end where id = s.id;
  update public.research_requests set status = case when p_accept then 'accepted' else 'cancelled' end where id = r.id;
  update public.research_disputes
     set status = 'resolved', resolution = left(coalesce(p_resolution, ''), 5000), resolved_by = auth.uid(), resolved_at = now()
   where id = d.id;
  insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
  values (auth.uid(), 'admin', 'research_dispute_resolved', 'research_disputes', d.id::text,
          jsonb_build_object('request_id', r.id, 'accepted', p_accept));
end
$$;

-- A moderator takes a request off the public list. The record stays with the parties.
create function public.research_remove(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.research_requests;
begin
  if not public.is_moderator() then
    raise exception 'Only a moderator can remove a request.' using errcode = '42501';
  end if;
  select * into r from public.research_requests where id = p_request for update;
  if not found or r.status = 'draft' then raise exception 'No published request to remove.'; end if;
  update public.research_proposals set status = 'rejected' where request_id = r.id and status = 'pending';
  update public.research_disputes
     set status = 'resolved', resolution = 'Removed by a moderator.', resolved_by = auth.uid(), resolved_at = now()
   where request_id = r.id and status <> 'resolved';
  update public.research_requests
     set visibility = 'private', status = case when status = 'accepted' then status else 'cancelled' end
   where id = r.id;
  insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
  values (auth.uid(), 'admin', 'research_removed', 'research_requests', r.id::text,
          jsonb_build_object('was', r.status));
end
$$;

do $grant$
declare f text;
begin
  foreach f in array array[
    'research_publish(uuid)', 'research_choose(uuid)', 'research_step_down(uuid)', 'research_submit(uuid)',
    'research_decide(uuid,text,text)', 'research_dispute(uuid,text)', 'research_cancel(uuid)',
    'research_resolve(uuid,boolean,text,text)', 'research_remove(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end
$grant$;
