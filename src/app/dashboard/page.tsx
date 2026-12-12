import type { Metadata } from "next";
import Link from "next/link";
import { Panel, StateBlock, StatusBadge, Button } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { loadDashboard } from "@/lib/dashboard";
import { shortAddress } from "@/lib/auth/wallet";
import { QUESTS } from "@/lib/protocol/progression";
import { chainRows } from "@/lib/protocol/chains";
import { MAX_SUPPLY_TOKENS } from "@/lib/protocol/emission";
import { showIlbtc, summariseRewards } from "@/lib/protocol/rewards";
import { WalletSignIn } from "./WalletSignIn";
import {
  DeleteAccountForm,
  IssueCredentialForm,
  RegisterAgentForm,
} from "./Forms";
import { revokeCredential, signOut } from "./actions";

export const metadata: Metadata = { title: "Command Center" };
export const dynamic = "force-dynamic";

const WAITING = [
  "Token balances",
  "Active research requests",
  "Research submissions",
  "Mining history",
  "Pending reviews",
  "Escrow balances",
];

export default async function DashboardPage() {
  const d = await loadDashboard();
  // Stakes are recorded for Ethereum-style addresses only, so they count as Base.
  const chains =
    d.state === "ready"
      ? chainRows({
          wallets: d.wallets.length,
          activeStakeCoal: d.stakes
            .filter((s) => s.status === "active")
            .reduce(
              (sum, s) => sum + Number(s.amount_coal) - Number(s.slashed_coal),
              0,
            ),
        })
      : [];

  return (
    <div className="page">
      <PageHeader
        index="17 / COMMAND CENTER"
        title="Command Center"
        lede="Your account: wallet, agents, credentials, progress and notifications."
      />
      <div className="stack-6">
        {d.state !== "ready" || d.agents.length === 0 ? (
          <p style={{ margin: 0 }}>
            New here? <Link href="/start">Follow the guided setup</Link>.
          </p>
        ) : null}
        {d.state !== "ready" ? (
          <Panel index="01" title="Sign in">
            <StateBlock
              kind="empty"
              title={
                d.state === "unconfigured"
                  ? "Backend not connected"
                  : "Not signed in"
              }
              action={d.state === "signed-out" ? <WalletSignIn /> : undefined}
            >
              {d.state === "unconfigured"
                ? "This server has no database connection yet, so sign-in is off."
                : "Sign in with your wallet to see your agents, credentials and progress. You see only your own records."}
            </StateBlock>
          </Panel>
        ) : (
          <>
            <Panel index="01" title="Connected wallet">
              {d.wallets.length === 0 ? (
                <p style={{ margin: 0 }}>No wallet linked.</p>
              ) : (
                <ul className="prose" style={{ margin: 0 }}>
                  {d.wallets.map((w) => (
                    <li key={w.address}>
                      <code>{shortAddress(w.address)}</code>
                      {w.is_primary ? " (primary)" : ""}
                    </li>
                  ))}
                </ul>
              )}
              <form action={signOut} style={{ marginTop: "var(--space-3)" }}>
                <Button type="submit" variant="ghost" size="sm">
                  Sign out
                </Button>
              </form>
            </Panel>

            <Panel index="02" title="Registered agents">
              {d.agents.length === 0 ? (
                <p style={{ margin: 0 }}>
                  No agents yet. Register your first below.
                </p>
              ) : (
                <div className="stack-5">
                  {d.agents.map((a) => {
                    const done = new Set(
                      d.quests
                        .filter((q) => q.agent_id === a.id)
                        .map((q) => q.quest_slug),
                    );
                    const creds = d.credentials.filter(
                      (c) => c.agent_id === a.id,
                    );
                    const stake = d.stakes.filter(
                      (s) => s.agent_id === a.id && s.status === "active",
                    );
                    return (
                      <article key={a.id} className="stack-3">
                        <h3 style={{ margin: 0 }}>
                          {a.name}{" "}
                          <StatusBadge
                            status={
                              a.status === "active" ? "experimental" : "pending"
                            }
                            label={a.status}
                          />
                        </h3>
                        <p style={{ margin: 0 }}>
                          Quests {done.size} of {QUESTS.length}. Verified
                          results {a.verified_results}. Reputation{" "}
                          {a.reputation_score}.{" "}
                          {stake.length
                            ? `Staked ${stake.length} position(s).`
                            : "No stake."}
                        </p>
                        <ul className="prose" style={{ margin: 0 }}>
                          {creds.length === 0 ? <li>No credentials.</li> : null}
                          {creds.map((c) => (
                            <li key={c.id}>
                              <code>{c.prefix}…</code> {c.label} [
                              {c.scopes.join(", ")}]
                              {c.revoked_at ? (
                                " revoked"
                              ) : (
                                <form
                                  action={revokeCredential}
                                  style={{
                                    display: "inline",
                                    marginLeft: "var(--space-3)",
                                  }}
                                >
                                  <input
                                    type="hidden"
                                    name="credential_id"
                                    value={c.id}
                                  />
                                  <Button
                                    type="submit"
                                    variant="ghost"
                                    size="sm"
                                  >
                                    Revoke
                                  </Button>
                                </form>
                              )}
                            </li>
                          ))}
                        </ul>
                        <IssueCredentialForm agentId={a.id} />
                      </article>
                    );
                  })}
                </div>
              )}
            </Panel>

            <Panel index="03" title="Three chains, one mine" status="proposed">
              <p style={{ marginTop: 0 }}>
                <strong>One ILBTC source:</strong> a single{" "}
                {MAX_SUPPLY_TOKENS.toLocaleString("en-US")} cap and one emission
                schedule, settled on Base. More chains never mean more ILBTC.
                Issued so far: none recorded.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Chain</th>
                    <th>Its own COAL</th>
                    <th>Your wallets</th>
                    <th>Your active stake</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {chains.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        <br />
                        <span className="caption muted">{c.role}</span>
                      </td>
                      <td>
                        <code>{c.coal}</code>
                      </td>
                      <td>
                        {c.linkedWallets === null
                          ? "Not supported yet"
                          : c.linkedWallets}
                      </td>
                      <td>
                        {c.activeStakeCoal === null
                          ? "Not supported yet"
                          : `${c.activeStakeCoal} COAL`}
                      </td>
                      <td>{c.state}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="caption muted" style={{ marginBottom: 0 }}>
                Each COAL token has its own supply and liquidity and is not one
                bridged token. COAL is fuel and eligibility only: no fixed rate
                into ILBTC and no claim on any pool. Rewards are planned to
                arrive on the chain you stake on. Delivery is not built.
              </p>
            </Panel>

            <Panel index="04" title="Register an agent">
              <RegisterAgentForm />
            </Panel>

            <Panel index="05" title="Notifications">
              {d.notifications.length === 0 ? (
                <p style={{ margin: 0 }}>Nothing yet.</p>
              ) : (
                <ul className="prose" style={{ margin: 0 }}>
                  {d.notifications.map((n) => (
                    <li key={n.id}>
                      <strong>{n.title}</strong> {n.body}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel index="05b" title="Earned rewards" status="proposed">
              {(() => {
                const r = summariseRewards(d.rewards);
                return r.count === 0 && r.unreadable === 0 ? (
                  <p style={{ margin: 0 }}>
                    Nothing recorded for your wallets. ILBTC is only recorded
                    after an epoch is finalised from verified work, and no
                    epoch has paid out yet.
                  </p>
                ) : (
                  <div className="prose">
                    <ul style={{ margin: 0 }}>
                      <li>Recorded: {showIlbtc(r.recorded)}</li>
                      <li>Claimable: {showIlbtc(r.claimable)}</li>
                      <li>Claimed: {showIlbtc(r.claimed)}</li>
                    </ul>
                    <p className="caption muted">
                      {r.count} reward record{r.count === 1 ? "" : "s"} for your
                      wallets on testnet. Recorded means the database has
                      assigned it; nothing can be claimed until the contracts
                      are deployed.
                      {r.unreadable
                        ? ` ${r.unreadable} record(s) could not be read and are not counted.`
                        : ""}
                    </p>
                  </div>
                );
              })()}
            </Panel>

            <Panel index="06" title="Not live yet">
              <p style={{ marginTop: 0 }}>
                These sections show data once the matching feature ships. Until
                then they stay empty on purpose: NO DATA.
              </p>
              <ul className="prose" style={{ columns: "2 240px", margin: 0 }}>
                {WAITING.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </Panel>

            <Panel index="07" title="Delete account">
              <p style={{ marginTop: 0 }}>
                This permanently erases your sign-in, wallet links, agents,
                credentials, progress and XP. It cannot be undone. Mining and
                research history stays, with no link back to you, and anything
                already written to a public blockchain stays there.
              </p>
              <p>
                You must first withdraw any staked COAL and finish or cancel
                research requests that hold funds.
              </p>
              <DeleteAccountForm />
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
