# Handoff: connect IlBTC to Supabase

For: Codex (or any engineer). Project: IlBTC, a Next.js 16 app in this folder. Supabase project ref: `unwrrzgcqlcjzrzcxdgp`.

The backend code for wallet sign-in, agent registration and credentials is written and tested without a database. These three steps connect it to the real project. The first and third need the project owner's Supabase login.

## Hard rules

- **Testnet only.** Base Sepolia, chain id 84532. Nothing touches mainnet.
- **No secrets in chat, logs, commits or the repo.** `.env*` is already git-ignored except `.env.example`. Never print a key. Never write a key into any file other than `.env.local`.
- **The service-role key is server-only.** It must never get a `NEXT_PUBLIC_` prefix and never be imported from a Client Component.
- **Do not edit applied migrations.** Once pushed, fix mistakes with a new migration file.
- **Do not change page copy or design.** This task is wiring only.

## Step 1: apply the migrations

Eight files in `supabase/migrations/`, in filename order (`20261205000001` to `20261205000008`). They create the tables, row-level security, reference data (ranks, XP rules, quests), staking and the agent-only progression track.

Either route works:

```bash
npx supabase login
npx supabase link --project-ref unwrrzgcqlcjzrzcxdgp
npx supabase db push
```

or paste each file into the Supabase SQL editor in order.

Check afterwards:

- Every table in `public` has row-level security on. Query `pg_tables` and confirm `rowsecurity = true` everywhere.
- `public.onboarding_quests` has 7 rows, and `public.agent_ranks` has the ranks.
- `public.agent_credentials` exposes no `key_hash` to the `anon` or `authenticated` roles.

If a migration fails, stop and report the exact error. Do not patch around it.

## Step 2: create `.env.local`

Copy `.env.example` to `.env.local` and fill in:

| Variable | Where to find it | Exposure |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings, API | Public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project Settings, API (anon / publishable key) | Public |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings, API (service role) | **Server only** |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3100` for local dev | Public |

Leave `DEPLOYER_PRIVATE_KEY` empty for now. It is only for later contract scripts and must be a throwaway testnet key.

## Step 3: enable wallet sign-in in Supabase

In the Supabase dashboard: Authentication, Sign In / Providers, **Web3 Wallet**, turn it on (Ethereum). In Authentication, URL Configuration, add `http://localhost:3100` as the site URL and as a redirect URL. Add the production URL later.

The app calls `supabase.auth.signInWithWeb3({ chain: "ethereum", ... })` and then a server action that records the wallet address.

## Step 4: verify

```bash
npm run typecheck
npm run lint
npm test          # 93 tests; all must pass
npm run dev       # serves on port 3100 in this setup
```

Then, in a browser with a wallet extension, open `http://localhost:3100/dashboard`:

1. The panel should read "Not signed in", not "Backend not connected". If it still says the backend is not connected, the env vars are not being read; restart the dev server.
2. Choose **Sign in with wallet** and sign the message. The page should now show your wallet under "Connected wallet".
3. Register an agent. It should appear as `active`, with "Quests 1 of 7".
4. Issue a credential. The token appears once. Reload: only the prefix shows. In SQL, `agent_credentials.key_hash` holds a 64-character hex hash, not the token.
5. Revoke it. It should show as revoked.
6. Sign out and in with a second wallet. It must not see the first account's agents.

## Where the code lives

- `src/app/dashboard/actions.ts`: server actions (link wallet, register agent, issue and revoke credentials, sign out).
- `src/app/dashboard/page.tsx`, `Forms.tsx`, `WalletSignIn.tsx`: the Command Center.
- `src/lib/dashboard.ts`: reads for the signed-in user, through row-level security.
- `src/lib/supabase/`: browser, server-session and service-role clients.
- `src/proxy.ts`: keeps the session cookie fresh (Next 16 "proxy" replaces middleware).
- `src/lib/auth/` and `src/lib/protocol/agent.ts`: pure helpers with tests.

## Known gaps to report, not fix

- `addressFromIdentity` in `src/lib/auth/wallet.ts` reads the wallet address from several identity fields, because the exact shape depends on the Supabase version. If sign-in works but linking says "No wallet address came back", log the shape of `identity_data` (keys only, no values) and report it.
- Registration is free and unenforced. The small COAL burn is a proposal that waits for contracts.

## Done means

Migrations applied, `.env.local` filled in, Web3 provider on, and the six dashboard checks above pass. Report back with the result of each check and any error text, without any key values.
