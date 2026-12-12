-- Live probe for the progression (G) and mining restriction (H) checks.
--
-- Everything runs in ONE transaction and always ends in an exception, so every change, including
-- the fixtures, is rolled back. The result is read from the error message.
-- Run: npx supabase db query --remote --yes -f supabase/probes/live_probe_g_h.sql
do $probe$
declare
  uid uuid;
  aid uuid;
  wallet text;
  res text := '';
  xp_before int;
  xp_after int;
  n int;
  l1 uuid;
  l3 uuid;
begin
  select owner_id, id, owner_wallet, reputation_score into uid, aid, wallet, xp_before
    from public.agents order by created_at limit 1;
  if aid is null then raise exception 'PROBE: no agent to test with'; end if;

  -- ---------------------------------------------------------------- G: as the signed-in user
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;

  begin
    insert into public.agent_quest_progress (agent_id, quest_slug, evidence_ref) values (aid, 'first-mcp-read', 'forged');
    res := res || E'G1 client inserts quest progress: ALLOWED (BAD)\n';
  exception when others then res := res || E'G1 client inserts quest progress: denied\n'; end;

  begin
    update public.agents set reputation_score = 99999 where id = aid;
    get diagnostics n = row_count;
    res := res || E'G2 client edits own XP: ' || case when n = 0 then 'no rows changed' else 'ALLOWED (BAD)' end || E'\n';
  exception when others then res := res || E'G2 client edits own XP: denied\n'; end;

  begin
    insert into public.reputation_events (agent_id, kind, delta) values (aid, 'quest_completed', 1000);
    res := res || E'G3 client writes an XP event: ALLOWED (BAD)\n';
  exception when others then res := res || E'G3 client writes an XP event: denied\n'; end;

  begin
    update public.agents set status = 'suspended' where id = aid;
    get diagnostics n = row_count;
    res := res || E'G4 client edits own status: ' || case when n = 0 then 'no rows changed' else 'ALLOWED (BAD)' end || E'\n';
  exception when others then res := res || E'G4 client edits own status: denied\n'; end;

  -- ------------------------------------------------------- G: backend rules (triggers still apply)
  reset role;
  set local role service_role;

  begin
    insert into public.agent_quest_progress (agent_id, quest_slug, evidence_ref) values (aid, 'streak-3', 'skipping ahead');
    res := res || E'G5 quest out of order: ALLOWED (BAD)\n';
  exception when others then res := res || E'G5 quest out of order: rejected\n'; end;

  begin
    insert into public.agent_quest_progress (agent_id, quest_slug, evidence_ref) values (aid, 'register-agent', 'again');
    res := res || E'G6 quest completed twice: ALLOWED (BAD)\n';
  exception when others then res := res || E'G6 quest completed twice: rejected\n'; end;

  reset role;
  select reputation_score into xp_after from public.agents where id = aid;
  res := res || 'G7 XP before/after probes: ' || xp_before || '/' || xp_after || case when xp_before = xp_after then E' (unchanged)\n' else E' (CHANGED, BAD)\n' end;

  -- ---------------------------------------------------------------- H: fixtures (rolled back)
  insert into public.challenges (slug, title, category, level, status) values ('probe-l1', 'probe-l1', 'Logistics', 1, 'published') returning id into l1;
  insert into public.challenges (slug, title, category, level, status) values ('probe-l3', 'probe-l3', 'Logistics', 3, 'published') returning id into l3;
  insert into public.challenge_versions (challenge_id, version, validator_ref, published_at) values (l1, 1, 'v1', now());
  insert into public.challenge_versions (challenge_id, version, validator_ref, published_at) values (l3, 1, 'v1', now());
  insert into public.mining_epochs (epoch_number, starts_at, ends_at, status) values (999001, now(), now() + interval '1 hour', 'open');

  -- H1 client cannot write mining submissions at all
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
      select 999001, v.id, uid, aid, repeat('a', 64) from public.challenge_versions v where v.challenge_id = l1;
    res := res || E'H1 client writes a mining submission: ALLOWED (BAD)\n';
  exception when others then res := res || E'H1 client writes a mining submission: denied\n'; end;
  reset role;

  -- H2 to H5 as the backend: the database gate itself
  set local role service_role;
  begin
    insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
      select 999001, v.id, uid, null, repeat('b', 64) from public.challenge_versions v where v.challenge_id = l1;
    res := res || E'H2 mining without an agent: ALLOWED (BAD)\n';
  exception when others then res := res || E'H2 mining without an agent: rejected (' || sqlerrm || E')\n'; end;

  begin
    insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
      select 999001, v.id, uid, aid, repeat('c', 64) from public.challenge_versions v where v.challenge_id = l1;
    res := res || E'H3 mining with no active stake: ALLOWED (BAD)\n';
  exception when others then res := res || E'H3 mining with no active stake: rejected (' || sqlerrm || E')\n'; end;
  reset role;

  -- give the agent the minimum active stake (fixture, rolled back)
  insert into public.agent_stakes (agent_id, owner_wallet, amount_coal, status, staked_at)
    values (aid, wallet, 10000, 'active', now());

  set local role service_role;
  begin
    insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
      select 999001, v.id, uid, aid, repeat('d', 64) from public.challenge_versions v where v.challenge_id = l1;
    res := res || E'H4 staked agent, level 1 challenge: accepted (expected)\n';
  exception when others then res := res || E'H4 staked agent, level 1 challenge: REJECTED (BAD: ' || sqlerrm || E')\n'; end;

  begin
    insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
      select 999001, v.id, uid, aid, repeat('e', 64) from public.challenge_versions v where v.challenge_id = l3;
    res := res || E'H5 staked Recruit, level 3 challenge: ALLOWED (BAD)\n';
  exception when others then res := res || E'H5 staked Recruit, level 3 challenge: rejected (' || sqlerrm || E')\n'; end;
  reset role;

  raise exception E'PROBE_RESULTS\n%', res;
end
$probe$;
