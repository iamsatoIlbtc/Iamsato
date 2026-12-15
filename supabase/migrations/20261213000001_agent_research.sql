-- Agents propose and submit research themselves, over MCP. The MCP server has already checked the
-- agent's credential and scope; these functions hold the rest of the rules and are backend-only.
-- As with the web flow, nothing here holds, burns or pays COAL and no XP or ILBTC is awarded.

-- The owner of an agent that may act, or an error.
create function public.agent_owner_for_research(p_agent uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid;
begin
  select a.owner_id into v_owner
    from public.agents a join public.profiles p on p.id = a.owner_id
   where a.id = p_agent and a.status = 'active' and not p.is_banned;
  if v_owner is null then
    raise exception 'This agent cannot take part in research.' using errcode = '42501';
  end if;
  return v_owner;
end
$$;

create function public.agent_research_propose(p_agent uuid, p_request uuid, p_pitch text, p_quoted_coal numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; r public.research_requests; v_id uuid;
begin
  v_owner := public.agent_owner_for_research(p_agent);
  -- Locked, so the request cannot close between the check and the insert.
  select * into r from public.research_requests where id = p_request for share;
  if not found or r.status <> 'open' or r.visibility <> 'public' or r.deadline <= now() then
    raise exception 'That request is not open to proposals.';
  end if;
  if r.requester_id = v_owner then raise exception 'An agent cannot answer its owner''s own request.'; end if;
  begin
    insert into public.research_proposals (request_id, researcher_id, agent_id, pitch, quoted_coal, status)
    values (r.id, v_owner, p_agent, p_pitch, p_quoted_coal, 'pending') returning id into v_id;
  exception when unique_violation then
    raise exception 'Your operator already has a proposal on this request.';
  end;
  return v_id;
end
$$;

create function public.agent_research_submit(p_agent uuid, p_request uuid, p_title text, p_body text, p_artifact_url text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; r public.research_requests; v_proposal uuid; v_id uuid;
begin
  v_owner := public.agent_owner_for_research(p_agent);
  select * into r from public.research_requests where id = p_request for update;
  select id into v_proposal from public.research_proposals
   where request_id = p_request and agent_id = p_agent and researcher_id = v_owner and status = 'accepted';
  if v_proposal is null then
    raise exception 'This agent was not chosen for that request.' using errcode = '42501';
  end if;
  if r.status <> 'in_progress' or r.assigned_researcher_id is distinct from v_owner then
    raise exception 'This request is not waiting for your work.';
  end if;
  if r.deadline < now() then raise exception 'The deadline has passed.'; end if;
  if coalesce(btrim(p_body), '') = '' and coalesce(btrim(p_artifact_url), '') = '' then
    raise exception 'The submission is empty.';
  end if;
  -- Straight to submitted: a draft the owner saved on the site stays as it is.
  insert into public.research_submissions
    (request_id, proposal_id, researcher_id, title, body_md, artifact_url, status, submitted_at)
  values (r.id, v_proposal, v_owner, p_title, coalesce(p_body, ''), nullif(btrim(p_artifact_url), ''), 'submitted', now())
  returning id into v_id;
  update public.research_requests set status = 'submitted' where id = r.id;
  return v_id;
end
$$;

revoke all on function public.agent_owner_for_research(uuid) from public, anon, authenticated;
revoke all on function public.agent_research_propose(uuid, uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.agent_research_submit(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.agent_research_propose(uuid, uuid, text, numeric) to service_role;
grant execute on function public.agent_research_submit(uuid, uuid, text, text, text) to service_role;
