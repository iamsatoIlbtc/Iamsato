-- Level 1 challenge family 4: capacitated vehicle routing ("depot-runs").
-- Deterministic and public like the other three: the instance comes from the epoch seed and the
-- validator computes the exact optimum, so there is no hidden data. Adding it to the pool means
-- the hourly rotation cycles through four families instead of three.

with c as (
  insert into public.challenges (slug, title, category, level, difficulty, summary, status, current_version) values
    ('depot-runs', 'Depot runs', 'Routing', 1, 'medium',
     'Deliver to every customer from one depot with trucks of limited capacity. Split the stops into runs and keep the total driving short.', 'published', 1)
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
