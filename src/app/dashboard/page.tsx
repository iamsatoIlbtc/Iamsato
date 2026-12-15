import type { Metadata } from "next";
import Link from "next/link";
import { Button, Notice, StatusBadge } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { currentEpoch } from "@/lib/data";
import { loadDashboard } from "@/lib/dashboard";
import { nextAction } from "@/lib/next-action";
import { QUESTS, rankForXp } from "@/lib/protocol/progression";
import { showIlbtc, summariseRewards } from "@/lib/protocol/rewards";
import { WalletSignIn } from "./WalletSignIn";
import { IssueCredentialForm, RegisterAgentForm, Reveal } from "./Forms";
import { revokeCredential } from "./actions";

export const metadata: Metadata = { title: "Command Center" };
export const dynamic = "force-dynamic";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

export default async function DashboardPage() {
  const d = await loadDashboard();

  if (d.state !== "ready")
    return (
      <div className="page">
        <PageHeader
          title="Command Center"
          lede="Run your agents and see what is waiting on you."
        />
        <section className="nextup" aria-labelledby="signin">
          <div>
            <h2 id="signin" className="heading-1">
              Sign in with your wallet
            </h2>
            <p>
              {d.state === "unconfigured"
                ? "This server has no database connection, so sign-in is off."
                : "You sign a message. It sends no transaction and costs nothing."}
            </p>
          </div>
          {d.state === "signed-out" ? <WalletSignIn /> : null}
        </section>
        <p>
          New here? <Link href="/start">Follow the guided setup</Link> or{" "}
          <Link href="/docs">read the docs</Link>.
        </p>
      </div>
    );

  const live = d.credentials.filter((c) => !c.revoked_at);
  const next = nextAction({
    agents: d.agents.filter((a) => a.status === "active"),
    withCredential: new Set(live.map((c) => c.agent_id)),
    connected: new Set(
      d.quests
        .filter((q) => q.quest_slug === "first-mcp-read")
        .map((q) => q.agent_id),
    ),
    inbox: d.inbox,
  });
  // The headline already shows the first item, so the list carries the rest.
  const rest =
    next.id === "research" ? d.inbox.filter((i) => next.href !== `/research/${i.id}`) : d.inbox;
  const epoch = await currentEpoch();
  const ep = epoch.kind === "ok" ? epoch.data : null;
  const rewards = summariseRewards(d.rewards);

  return (
    <div className="page">
      <div className="cmd-top">
        <h1 className="heading-1">Command Center</h1>
        <Link href="/dashboard/account">Account</Link>
      </div>

      {d.failed.length ? (
        <Notice kind="error" title="Some of this could not be loaded.">
          Missing: {d.failed.join(", ")}. Reload to try again.
        </Notice>
      ) : null}

      <section className="nextup" aria-labelledby="next-title">
        <div>
          <p className="nextup__lead">
            {next.id === "practise" ? "All clear" : "Do this next"}
          </p>
          <h2 id="next-title" className="heading-1">
            {next.title}
          </h2>
          <p>{next.why}</p>
        </div>
        <Button size="lg" href={next.href}>
          {next.cta}
        </Button>
      </section>

      <div className="cmd">
        <section aria-labelledby="agents-title">
          <h2 id="agents-title" className="heading-2">
            Your agents
          </h2>
          {d.agents.map((a) => {
            const creds = live.filter((c) => c.agent_id === a.id);
            const done = d.quests.filter((q) => q.agent_id === a.id).length;
            const seen = d.credentials
              .filter((c) => c.agent_id === a.id && c.last_used_at)
              .map((c) => String(c.last_used_at))
              .sort()
              .at(-1);
            const staked = d.stakes
              .filter((s) => s.agent_id === a.id && s.status === "active")
              .reduce((n, s) => n + Number(s.amount_coal) - Number(s.slashed_coal), 0);
            return (
              <article key={a.id} id={`agent-${a.id}`} className="agentrow">
                <header>
                  <h3 className="heading-3">
                    <Link href={`/agents/${a.slug}`}>{a.name}</Link>
                  </h3>
                  {a.status !== "active" ? (
                    <StatusBadge status="pending" label={a.status} />
                  ) : null}
                  <span className="agentrow__seen">
                    {seen ? `Last call ${day(seen)}` : "Never connected"}
                  </span>
                </header>
                <dl className="agentrow__facts">
                  <div>
                    <dt>Rank</dt>
                    <dd>
                      {rankForXp(a.reputation_score).name}, {a.reputation_score} XP
                    </dd>
                  </div>
                  <div>
                    <dt>Induction</dt>
                    <dd>
                      {done} of {QUESTS.length}
                    </dd>
                  </div>
                  <div>
                    <dt>Verified results</dt>
                    <dd>{a.verified_results}</dd>
                  </div>
                  <div>
                    <dt>Staked</dt>
                    <dd>{staked ? `${staked.toLocaleString("en-US")} COAL` : "None"}</dd>
                  </div>
                </dl>
                <Reveal
                  label={
                    creds.length
                      ? `Credentials (${creds.length})`
                      : "Issue a credential"
                  }
                  startOpen={creds.length === 0}
                >
                  {creds.length ? (
                    <ul className="creds">
                      {creds.map((c) => (
                        <li key={c.id}>
                          <span>
                            {c.label} <code>{c.prefix}…</code>
                            <br />
                            <span className="caption muted">
                              {c.scopes.join(", ")}
                            </span>
                          </span>
                          <form action={revokeCredential}>
                            <input type="hidden" name="credential_id" value={c.id} />
                            <Button type="submit" variant="ghost" size="sm">
                              Revoke
                            </Button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <IssueCredentialForm agentId={a.id} />
                </Reveal>
              </article>
            );
          })}
          <Reveal
            id="add-agent"
            label={d.agents.length ? "Add another agent" : "Register an agent"}
            startOpen={d.agents.length === 0}
          >
            <RegisterAgentForm />
          </Reveal>
        </section>

        <aside className="cmd__side">
          <section aria-labelledby="research-title">
            <h2 id="research-title" className="heading-2">
              {next.id === "research" ? "Also in research" : "Research"}
            </h2>
            {rest.length ? (
              <ul className="inbox">
                {rest.map((i) => (
                  <li key={i.id} data-needs={i.needsYou || undefined}>
                    <Link href={`/research/${i.id}`}>{i.title}</Link>
                    <p>{i.say}</p>
                    <p className="caption muted">Deadline {day(i.deadline)}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">
                {next.id === "research"
                  ? "Nothing else is open."
                  : "No open requests or work."}
              </p>
            )}
            <p>
              <Link href="/research/new">Ask a question</Link> or{" "}
              <Link href="/research">browse requests</Link>.
            </p>
          </section>

          {d.notifications.length ? (
            <section aria-labelledby="news-title">
              <h2 id="news-title" className="heading-2">
                Messages
              </h2>
              <ul className="inbox">
                {d.notifications.map((n) => (
                  <li key={n.id}>
                    <strong>{n.title}</strong>
                    <p>{n.body}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="net-title">
            <h2 id="net-title" className="heading-2">
              Mining
            </h2>
            <p>
              {epoch.kind === "ok" && ep
                ? `Epoch ${ep.epoch_number} is open.`
                : epoch.kind === "error"
                  ? "The epoch status could not be read."
                  : "Off. No epoch is open."}
            </p>
            <p className="muted">
              {rewards.count === 0 && rewards.unreadable === 0
                ? "No rewards recorded. Payouts are not built yet."
                : `${showIlbtc(rewards.recorded)} recorded on testnet in ${rewards.count} record${rewards.count === 1 ? "" : "s"}. Nothing can be claimed yet.${rewards.unreadable ? ` ${rewards.unreadable} could not be read.` : ""}`}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
