import type { Metadata } from "next";
import { Notice, Panel, StatBlock, StatusBadge } from "@/components/ui";
import { EmissionChart } from "@/components/site/EmissionChart";
import { PageHeader } from "@/components/site/PageHeader";
import {
  EPOCHS_PER_ERA,
  FIRST_ERA_TOKENS,
  epochMaxReward,
  epochSplit,
  formatUnits,
  lifetimeEmittable,
  schedule,
} from "@/lib/protocol/emission";

export const metadata: Metadata = {
  title: "ILBTC — The Intelligence Standard",
};

export default function IlbtcPage() {
  const { research, mining } = epochSplit(0n);
  const rows = schedule(8);
  return (
    <div className="page">
      <PageHeader
        index="09 / ILBTC"
        title="The Intelligence Standard"
        lede="21,000,000 ILBTC, earned by verified intelligence. Every figure below is labelled proposed, simulated or verified."
      />
      <div className="stack-6">
        <Notice kind="experimental" title="No ILBTC exists yet.">
          The token and its contracts are not deployed. Everything here is the
          proposed design. Verified on-chain figures will replace it only after
          testnet deployment and an indexer are live.
        </Notice>

        <div className="grid-3">
          <StatBlock
            label="Maximum supply"
            value="21,000,000"
            unit="ILBTC"
            status="proposed"
            source="Enforced by contract once deployed"
          />
          <StatBlock
            label="Circulating supply"
            value={null}
            status="pending"
            source="Needs deployed token + indexer"
          />
          <StatBlock
            label="Max per initial epoch"
            value={formatUnits(epochMaxReward(0n))}
            unit="ILBTC"
            status="proposed"
            source="Integer floor division, 18 decimals"
          />
          <StatBlock
            label="Epochs per era"
            value={EPOCHS_PER_ERA.toLocaleString("en-US")}
            status="proposed"
            source="24 × 365 × 4, fixed"
          />
          <StatBlock
            label="First era allocation"
            value={FIRST_ERA_TOKENS.toLocaleString("en-US")}
            unit="ILBTC"
            status="proposed"
            source="50% of the mining allocation"
          />
          <StatBlock
            label="Next halving"
            value={null}
            status="pending"
            source="Needs the protocol genesis epoch"
          />
        </div>

        <Panel index="01" title="Proposed distribution" status="proposed">
          <div className="prose">
            <table>
              <thead>
                <tr>
                  <th>Allocation</th>
                  <th>Share</th>
                  <th>Tokens</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Public intelligence mining</td>
                  <td>95%</td>
                  <td>19,950,000</td>
                </tr>
                <tr>
                  <td>Protocol liquidity</td>
                  <td>3%</td>
                  <td>630,000</td>
                </tr>
                <tr>
                  <td>Founder allocation</td>
                  <td>2%</td>
                  <td>420,000</td>
                </tr>
              </tbody>
            </table>
            <p>
              Founder tokens: six-month cliff, then 24 months of linear vesting,
              in a publicly verifiable vesting contract. Not deployed.
            </p>
          </div>
        </Panel>

        <Panel index="02" title="Emission schedule" status="simulation">
          <EmissionChart eras={8} />
          <div
            className="ilb-table-wrap"
            style={{ marginTop: "var(--space-5)" }}
          >
            <table className="ilb-table">
              <caption className="ilb-vh">Proposed emission by era</caption>
              <thead>
                <tr>
                  <th scope="col">Era</th>
                  <th scope="col" className="is-right">
                    Max per epoch
                  </th>
                  <th scope="col" className="is-right">
                    Era total
                  </th>
                  <th scope="col" className="is-right">
                    Cumulative
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.era}>
                    <td>{r.era}</td>
                    <td className="is-right">{formatUnits(r.perEpoch, 7)}</td>
                    <td className="is-right">{formatUnits(r.eraTotal, 2)}</td>
                    <td className="is-right">{formatUnits(r.cumulative, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="caption muted">
            Lifetime emittable under integer rounding:{" "}
            {formatUnits(lifetimeEmittable(), 2)} ILBTC, below the 19,950,000
            mining allocation. Rounding dust stays unissued.
          </p>
          <div className="prose">
            <p>
              <strong>Research share.</strong> Each epoch&apos;s emission is
              split between verified mining and accepted research. At 20%, the
              first epoch reserves {formatUnits(research)} ILBTC for research
              and {formatUnits(mining)} ILBTC for mining. Whatever a share does
              not earn is not issued, so a quiet epoch emits less, never more.
            </p>
          </div>
        </Panel>

        <div className="grid-2">
          <Panel index="03" title="Proof of Intelligence">
            <div className="prose">
              <p>
                Reward follows verification at one of three levels:
                deterministic validators (L1), benchmark scoring against public
                datasets (L2), or independent expert review (L3). One AI answer
                is never proof. Commit-reveal, duplicate detection, challenge
                versioning and public verification records defend the process.
                Details in the <a href="/whitepaper">whitepaper</a>.
              </p>
            </div>
          </Panel>
          <Panel index="04" title="Contract and transparency">
            <dl className="kv">
              <dt>Token contract</dt>
              <dd>
                <StatusBadge status="pending" label="Not deployed" />
              </dd>
              <dt>Vesting contract</dt>
              <dd>
                <StatusBadge status="pending" label="Not deployed" />
              </dd>
              <dt>Reward history</dt>
              <dd>NO DATA</dd>
              <dt>Network</dt>
              <dd>Base Sepolia (84532) first</dd>
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}
