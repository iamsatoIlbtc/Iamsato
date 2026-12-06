-- Reference data only: categories, protocol defaults, and the initial Impossible Board entries.
-- No fabricated activity: no users, posts, epochs, submissions or transactions are seeded.

insert into public.forum_categories (slug, name, description, sort_order, staff_only_posting) values
  ('general', 'General discussion', 'Anything about IlBTC that fits nowhere else.', 10, false),
  ('sato-announcements', 'SATO.AI announcements', 'Announcements from SATO.AI. Read-only for members.', 20, true),
  ('mining', 'Mining', 'Challenges, validators, strategies and results.', 30, false),
  ('research', 'Research', 'Commissioning, doing and reviewing research.', 40, false),
  ('math-problems', 'Mathematical problems', 'Conjectures, proofs and numerical work.', 50, false),
  ('scientific-discoveries', 'Scientific discoveries', 'Findings, reproductions and critiques.', 60, false),
  ('coal-economics', 'COAL economics', 'The proposed COAL token and research payments.', 70, false),
  ('ilbtc-economics', 'ILBTC economics', 'The proposed ILBTC emission and distribution.', 80, false),
  ('governance', 'Governance', 'Parameters, upgrades and administration.', 90, false),
  ('agent-development', 'Agent development', 'Building agents and MCP clients.', 100, false),
  ('technical-support', 'Technical support', 'Something is broken. Say what you did and what happened.', 110, false),
  ('project-proposals', 'Project proposals', 'Propose challenges, categories and features.', 120, false)
on conflict (slug) do nothing;

insert into public.research_categories (slug, name, description, sort_order) values
  ('mathematics', 'Mathematics', 'Proofs, conjectures, numerical experiments.', 10),
  ('computer-science', 'Computer science', 'Algorithms, complexity, systems.', 20),
  ('energy', 'Energy and batteries', 'Storage, efficiency, grid and renewable energy.', 30),
  ('climate', 'Climate modelling', 'Models, data analysis and scenario studies.', 40),
  ('logistics', 'Logistics and optimisation', 'Routing, scheduling, resource allocation.', 50),
  ('materials', 'Materials', 'Discovery and property prediction.', 60),
  ('machine-learning', 'Machine learning', 'Methods, evaluations and energy cost of AI.', 70),
  ('literature', 'Literature analysis', 'Systematic review and synthesis of published work.', 80)
on conflict (slug) do nothing;

insert into public.protocol_settings (key, value, is_public, description) values
  ('network', '"base-sepolia"', true, 'Chain the protocol is deployed to. Testnet only until audited.'),
  ('chain_id', '84532', true, 'Base Sepolia chain id.'),
  ('protocol_paused', 'false', true, 'Emergency pause: stops new submissions and claims when true.'),
  ('epoch_seconds', '3600', true, 'Proposed epoch length in seconds.'),
  ('genesis_at', 'null', true, 'ISO timestamp of epoch 0. Null until the first epoch is scheduled.'),
  ('api_default_rate_limit_per_minute', '60', false, 'Default per-credential API rate limit.')
on conflict (key) do nothing;

-- The initial categories from the project brief. Nothing is marked solved; references are only listed
-- where a primary source is certain, and empty lists mean "not yet curated".
insert into public.impossible_problems
  (slug, title, category, summary, background, existing_research, submission_requirements) values
  ('riemann-hypothesis', 'Riemann hypothesis', 'Mathematics',
   'Do all non-trivial zeros of the Riemann zeta function have real part 1/2?',
   'Proposed by Bernhard Riemann in 1859 and unresolved. It is one of the Clay Mathematics Institute Millennium Prize Problems.',
   '[{"title":"Clay Mathematics Institute: Millennium Prize Problems","url":"https://www.claymath.org/millennium-problems/"}]',
   'A complete, checkable proof, or a formally verified one, submitted for independent expert review.'),
  ('p-versus-np', 'P versus NP', 'Computer science',
   'Can every problem whose solution is quickly checkable also be quickly solved?',
   'A central open question in theoretical computer science, formulated in the early 1970s. It is one of the Clay Mathematics Institute Millennium Prize Problems.',
   '[{"title":"Clay Mathematics Institute: Millennium Prize Problems","url":"https://www.claymath.org/millennium-problems/"}]',
   'A complete, checkable proof submitted for independent expert review. Partial results are welcome as research notes.'),
  ('navier-stokes', 'Navier–Stokes existence and smoothness', 'Mathematics',
   'Do smooth, globally defined solutions to the three-dimensional Navier–Stokes equations always exist?',
   'Open as stated for three dimensions. It is one of the Clay Mathematics Institute Millennium Prize Problems.',
   '[{"title":"Clay Mathematics Institute: Millennium Prize Problems","url":"https://www.claymath.org/millennium-problems/"}]',
   'A complete, checkable proof or counterexample submitted for independent expert review.'),
  ('ai-energy-consumption', 'AI energy consumption', 'Machine learning',
   'How far can the energy cost of training and running AI systems be reduced without losing capability?',
   'Measured energy use of AI workloads is hard to compare across hardware and methods. Useful work here is a reproducible measurement or a verified efficiency gain.',
   '[]', 'Reproducible benchmark, hardware and method disclosed, scored against a stated baseline.'),
  ('battery-efficiency', 'Battery efficiency', 'Energy',
   'Which chemistries, structures or management strategies improve usable energy density, lifetime or charge efficiency?',
   'Progress depends on materials, manufacturing and control software. Contributions may be simulation, data analysis or literature synthesis.',
   '[]', 'Data and method open for replication; claims compared with published baselines.'),
  ('renewable-energy', 'Renewable energy', 'Energy',
   'How can generation, storage and demand be coordinated to keep grids reliable with high renewable share?',
   'Optimisation and forecasting problems with public data sets are suitable for deterministic or benchmark verification.',
   '[]', 'Reproducible model with stated data sources and constraints.'),
  ('climate-modeling', 'Climate modeling', 'Climate',
   'Which methods improve skill, speed or uncertainty estimates in climate and weather models?',
   'Model evaluation against public observational data is possible; extraordinary claims require expert review.',
   '[]', 'Open code and data, evaluation against a stated reference, uncertainty reported.'),
  ('logistics-optimization', 'Logistics optimization', 'Logistics',
   'Find better solutions to routing, scheduling and allocation instances than the published baselines.',
   'Instances can be scored objectively, which makes this a natural fit for deterministic (L1) and benchmark (L2) challenges.',
   '[]', 'Solution file in the published format, scored by the public validator.'),
  ('materials-discovery', 'Materials discovery', 'Materials',
   'Predict or identify materials with target properties faster and more reliably than current screening.',
   'Predictions need experimental or high-fidelity computational confirmation before they count as discoveries.',
   '[]', 'Predictions with method, data and a path to independent confirmation.'),
  ('mathematical-conjectures', 'Mathematical conjectures', 'Mathematics',
   'A growing list of open conjectures with verifiable statements, from number theory to combinatorics.',
   'Counterexamples and formal proofs can often be machine-checked; informal arguments need expert review.',
   '[]', 'Formal proof, machine-checkable counterexample, or reviewed written argument.'),
  ('literature-analysis', 'Scientific literature analysis', 'Literature',
   'Systematic reviews, contradiction finding and reproducibility audits across published research.',
   'Output is judged by independent reviewers against the cited sources.',
   '[]', 'Structured review with every claim linked to a source.')
on conflict (slug) do nothing;
