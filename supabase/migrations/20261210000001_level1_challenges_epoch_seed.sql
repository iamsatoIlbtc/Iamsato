-- Level 1 challenges and the epoch seed.
-- PROPOSED, testnet only. Level 1 challenges are deterministic: a public seed builds the instance,
-- and a public validator (src/lib/challenges, ref 'ilbtc-l1@1') scores it. There is no hidden data.

-- The seed is drawn when an epoch opens and is public from then on. Scheduled epochs have none.
alter table public.mining_epochs
  add column seed text check (seed ~ '^[0-9a-f]{64}$');

-- The engine stays off until the project owner sets a genesis time (an ISO timestamp).
insert into public.protocol_settings (key, value, is_public, description) values
  ('epoch_genesis_at', 'null', true,
   'PROPOSED: start of epoch 0. While null the epoch engine is off and no epochs open.')
on conflict (key) do nothing;

with c as (
  insert into public.challenges (slug, title, category, level, difficulty, summary, status, current_version) values
    ('cargo-loading', 'Cargo loading', 'Logistics', 1, 'easy',
     'Pick the crates that fit the hold and carry the most value. Weights and values are given.', 'published', 1),
    ('relay-route', 'Relay route', 'Network', 1, 'easy',
     'Find the cheapest path between two relay stations over a given set of links. Links work both ways.', 'published', 1),
    ('bay-schedule', 'Bay schedule', 'Scheduling', 1, 'easy',
     'One loading bay, many requested time slots. Fit in as many jobs as you can without overlap.', 'published', 1)
  on conflict (slug) do nothing
  returning id, slug
)
insert into public.challenge_versions (challenge_id, version, spec, validator_ref, published_at)
select c.id, 1,
       jsonb_build_object(
         'family', c.slug,
         'deterministic', true,
         'scoring', 'Score from 0 to 1. 1 is provably optimal. Invalid answers score 0.',
         'instance', 'Built from the epoch seed. Use get_instance over MCP.'
       ),
       'ilbtc-l1@1', now()
  from c;
