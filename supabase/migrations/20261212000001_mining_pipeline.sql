-- Mining pipeline: commit during an epoch, reveal after it ends, verify with the public level 1
-- validator, resolve duplicates by commit order. Both functions run only for the backend.
--
-- Verifier row: code_hash is a hash of the declared identifier 'ilbtc-l1@1', NOT an attestation of
-- code. Reproducible builds and signed verifier results are not built yet.
insert into public.verifier_registry (name, version, code_hash, level, status)
values ('ilbtc-l1', '1', encode(sha256(convert_to('ilbtc-l1@1:declared', 'utf8')), 'hex'), 1, 'active')
on conflict (name, version) do nothing;

-- Post a commitment for epoch p_epoch, which must be the open one. Naming the epoch means a rollover
-- between reading it and committing fails loudly instead of landing in the wrong epoch. The commitment is a hash; the solution stays private until reveal.
create function public.commit_submission(p_agent uuid, p_epoch bigint, p_commitment text, p_max_per_epoch integer default 5)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e record;
  owner uuid;
  n integer;
  sid uuid;
begin
  if p_commitment !~ '^[0-9a-f]{64}$' then
    raise exception 'BAD_COMMITMENT' using errcode = 'P0001';
  end if;

  select * into e from public.mining_epochs
   where epoch_number = p_epoch and status = 'open' and starts_at <= now() and now() < ends_at;
  if not found then
    raise exception 'NO_OPEN_EPOCH' using errcode = 'P0001';
  end if;
  if e.challenge_version_id is null then
    raise exception 'EPOCH_HAS_NO_CHALLENGE' using errcode = 'P0001';
  end if;

  select owner_id into owner from public.agents where id = p_agent and status = 'active';
  if owner is null then
    raise exception 'AGENT_NOT_ACTIVE' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_agent::text));
  select count(*) into n from public.mining_submissions
   where epoch_number = e.epoch_number and agent_id = p_agent;
  if n >= p_max_per_epoch then
    raise exception 'COMMIT_LIMIT limit=%', p_max_per_epoch using errcode = 'P0001';
  end if;

  -- The stake and rank gates are enforced by the existing insert trigger.
  insert into public.mining_submissions (epoch_number, challenge_version_id, submitter_id, agent_id, commitment)
  values (e.epoch_number, e.challenge_version_id, owner, p_agent, p_commitment)
  returning id into sid;

  return jsonb_build_object(
    'submission_id', sid,
    'epoch_number', e.epoch_number,
    'challenge_version_id', e.challenge_version_id,
    'reveal_opens_at', e.ends_at
  );
end
$$;

-- Record a revealed solution with its verification result. The caller (the backend) has already checked that
-- the revealed solution matches the commitment and has run the public validator.
-- Duplicates: the earliest commitment to a given solution in an epoch is verified; later ones are 'duplicate'.
create function public.finalize_reveal(
  p_submission uuid,
  p_agent uuid,
  p_solution_hash text,
  p_solution_ref text,
  p_valid boolean,
  p_score numeric,
  p_report jsonb,
  p_verifier uuid,
  p_reproducible text,
  p_window_seconds integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  ends timestamptz;
  new_status text;
begin
  select * into s from public.mining_submissions where id = p_submission for update;
  if not found or s.agent_id <> p_agent then
    raise exception 'NO_SUCH_SUBMISSION' using errcode = 'P0001';
  end if;
  if s.status <> 'committed' then
    raise exception 'ALREADY_REVEALED' using errcode = 'P0001';
  end if;
  select ends_at into ends from public.mining_epochs where epoch_number = s.epoch_number;
  if now() < ends then
    raise exception 'REVEAL_TOO_EARLY' using errcode = 'P0001';
  end if;
  if now() >= ends + make_interval(secs => p_window_seconds) then
    raise exception 'REVEAL_CLOSED' using errcode = 'P0001';
  end if;

  if not p_valid then
    new_status := 'rejected';
  elsif exists (
    select 1 from public.mining_submissions o
     where o.id <> s.id and o.epoch_number = s.epoch_number
       and o.challenge_version_id = s.challenge_version_id
       and o.solution_hash = p_solution_hash and o.status = 'verified'
       and (o.created_at, o.id) < (s.created_at, s.id)
  ) then
    new_status := 'duplicate';
  else
    new_status := 'verified';
  end if;

  update public.mining_submissions
     set status = new_status, solution_hash = p_solution_hash, solution_ref = p_solution_ref, revealed_at = now()
   where id = s.id;

  insert into public.verification_results (submission_id, verifier_id, level, passed, score, report, reproducible_hash)
  values (s.id, p_verifier, 1, p_valid, p_score, p_report, p_reproducible);

  -- A later commitment to the same solution may have been verified first. Commit order decides.
  if new_status = 'verified' then
    update public.mining_submissions o set status = 'duplicate'
     where o.id <> s.id and o.epoch_number = s.epoch_number
       and o.challenge_version_id = s.challenge_version_id
       and o.solution_hash = p_solution_hash and o.status = 'verified'
       and (o.created_at, o.id) > (s.created_at, s.id);
  end if;

  return jsonb_build_object('status', new_status, 'epoch_number', s.epoch_number);
end
$$;

revoke all on function public.commit_submission(uuid, bigint, text, integer) from public, anon, authenticated;
grant execute on function public.commit_submission(uuid, bigint, text, integer) to service_role;
revoke all on function public.finalize_reveal(uuid, uuid, text, text, boolean, numeric, jsonb, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.finalize_reveal(uuid, uuid, text, text, boolean, numeric, jsonb, uuid, text, integer) to service_role;
