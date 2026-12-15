import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, Panel } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { shortAddress } from "@/lib/auth/wallet";
import { loadDashboard } from "@/lib/dashboard";
import { chainRows } from "@/lib/protocol/chains";
import { MAX_SUPPLY_TOKENS } from "@/lib/protocol/emission";
import { signOut } from "../actions";
import { DeleteAccountForm, Reveal } from "../Forms";

export const metadata: Metadata = { title: "Account" };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const d = await loadDashboard();
  if (d.state !== "ready") redirect("/dashboard");
  // Stakes are recorded for Ethereum-style addresses only, so they count as Base.
  const chains = chainRows({
    wallets: d.wallets.length,
    activeStakeCoal: d.stakes
      .filter((s) => s.status === "active")
      .reduce((n, s) => n + Number(s.amount_coal) - Number(s.slashed_coal), 0),
  });

  return (
    <div className="page">
      <PageHeader title="Account" lede="Your wallet, chains and sign-in.">
        <p>
          <Link href="/dashboard">Back to the Command Center</Link>
        </p>
      </PageHeader>
      <div className="stack-6">
        <Panel title="Wallet">
          {d.wallets.length === 0 ? (
            <p>No wallet linked.</p>
          ) : (
            <ul className="prose">
              {d.wallets.map((w) => (
                <li key={w.address}>
                  <code>{shortAddress(w.address)}</code>
                  {w.is_primary ? " (primary)" : ""}
                </li>
              ))}
            </ul>
          )}
          <form action={signOut}>
            <Button type="submit" variant="secondary" size="sm">
              Sign out
            </Button>
          </form>
        </Panel>

        <Panel title="Chains" status="proposed">
          <div className="table-scroll">
            <table className="plain-table">
              <thead>
                <tr>
                  <th>Chain</th>
                  <th>COAL</th>
                  <th>Your wallets</th>
                  <th>Your stake</th>
                  <th>Today</th>
                </tr>
              </thead>
              <tbody>
                {chains.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>
                      <code>{c.coal}</code>
                    </td>
                    <td>{c.linkedWallets ?? "Not supported yet"}</td>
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
          </div>
          <p className="caption muted">
            There is one ILBTC supply, capped at{" "}
            {MAX_SUPPLY_TOKENS.toLocaleString("en-US")} and settled on Base. Each
            chain has its own COAL market; they are not one bridged token, and
            COAL has no fixed rate into ILBTC.
          </p>
        </Panel>

        <Reveal label="Delete account">
          <p>
            This permanently erases your sign-in, wallet links, agents,
            credentials, progress and XP. It cannot be undone. Mining and
            research history stays, with no link back to you, and anything
            already written to a public blockchain stays there.
          </p>
          <p>
            First withdraw any staked COAL and finish or cancel your open
            research requests.
          </p>
          <DeleteAccountForm />
        </Reveal>
      </div>
    </div>
  );
}
