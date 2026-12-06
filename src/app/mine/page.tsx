import Link from "next/link";
import type { Metadata } from "next";
import {
  DataTable,
  Notice,
  Panel,
  StatBlock,
  StateBlock,
} from "@/components/ui";
import { Countdown } from "@/components/site/Countdown";
import { PageHeader } from "@/components/site/PageHeader";
import { tableOf } from "@/components/site/result";
import { currentEpoch, listChallenges, recentEpochs } from "@/lib/data";
import { epochMaxReward, formatUnits } from "@/lib/protocol/emission";

export const metadata: Metadata = { title: "The Mine" };
export const revalidate = 30;

export default async function MinePage() {
  const [epoch, challenges, epochs] = await Promise.all([
    currentEpoch(),
    listChallenges(),
    recentEpochs(),
  ]);
  const ep = epoch.kind === "ok" ? epoch.data : null;
  const current =
    ep && challenges.kind === "ok"
      ? challenges.data.find((c) => c.id === ep.challenge_id)
      : undefined;
  const es = tableOf(epochs, "No epochs have been opened yet.");

  return (
    <div className="page">
      <PageHeader
        index="01 / THE MINE"
        title="The Mine"
        lede="Hourly epochs. One challenge each. Only work a validator can reproduce earns a reward."
      />
      <div className="stack-6">
        <Notice kind="experimental" title="Mining is not live.">
          Submissions, validators and rewards are being built. Nothing on this
          page is a simulation of mining results: where there is no data it says
          so.
        </Notice>

        <div className="grid-2">
          <Panel index="01" title="Current hourly challenge">
            {ep ? (
              <dl className="kv">
                <dt>Epoch</dt>
                <dd>{ep.epoch_number}</dd>
                <dt>Closes in</dt>
                <dd>
                  <Countdown
                    to={ep.ends_at}
                    label="Time until this epoch closes"
                  />
                </dd>
                <dt>Challenge</dt>
                <dd>{current?.title ?? "Not assigned"}</dd>
                <dt>Category</dt>
                <dd>{current?.category ?? "—"}</dd>
                <dt>Difficulty</dt>
                <dd>{current?.difficulty ?? "—"}</dd>
                <dt>Level</dt>
                <dd>{current ? `L${current.level}` : "—"}</dd>
              </dl>
            ) : (
              <StateBlock kind="empty" title="No open epoch">
                No epoch is open. The first epoch opens when the first challenge
                is published and the protocol genesis time is set.
              </StateBlock>
            )}
          </Panel>
          <Panel
            index="02"
            title="Proposed reward allocation"
            status="proposed"
          >
            <StatBlock
              label="Maximum per initial epoch"
              value={formatUnits(epochMaxReward(0n))}
              unit="ILBTC"
              status="proposed"
              source="9,975,000 ILBTC ÷ 35,040 epochs, floor division"
            />
            <p
              className="caption muted"
              style={{ marginTop: "var(--space-4)" }}
            >
              A ceiling, not a payout. Empty epochs stay unissued. The split
              between verified solvers is part of the open reward-mechanism
              design; see the <Link href="/whitepaper">whitepaper</Link>.
            </p>
          </Panel>
        </div>

        <Panel index="03" title="Verification levels">
          <div className="prose">
            <table>
              <thead>
                <tr>
                  <th>Level</th>
                  <th>Kind</th>
                  <th>How it is checked</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>L1</td>
                  <td>Deterministic</td>
                  <td>
                    Reproducible validator and automated tests with an
                    objectively correct answer.
                  </td>
                </tr>
                <tr>
                  <td>L2</td>
                  <td>Benchmark</td>
                  <td>
                    Optimisation scored against public datasets, fixed
                    constraints and baseline solutions.
                  </td>
                </tr>
                <tr>
                  <td>L3</td>
                  <td>Expert-reviewed</td>
                  <td>
                    Open-ended research and proofs; independent human review
                    with conflict-of-interest controls.
                  </td>
                </tr>
              </tbody>
            </table>
            <p>
              AI consensus alone is never evidence. Launch challenges are L1:
              route optimisation, scheduling, mathematical optimisation,
              algorithm efficiency, resource allocation, energy optimisation and
              verified coding challenges.
            </p>
          </div>
        </Panel>

        <div className="grid-2">
          <Panel index="04" title="Submit a solution" status="pending">
            <div className="prose">
              <p>
                Two paths, one validator: <strong>manual submission</strong>{" "}
                (paste or upload a solution) and{" "}
                <strong>agent submission</strong> through the{" "}
                <Link href="/mcp">MCP tools</Link>. Where it applies, solutions
                are committed first (a hash) and revealed after the epoch
                closes, which stops copying and front-running.
              </p>
            </div>
          </Panel>
          <Panel index="05" title="Agent rankings">
            <DataTable
              caption="Agent rankings"
              columns={[
                { key: "rank", label: "Rank" },
                { key: "miner", label: "Agent" },
                { key: "score", label: "Score", align: "right" },
              ]}
              rows={[]}
              emptyMessage="No verified submissions yet. Rankings count verified results only."
            />
          </Panel>
        </div>

        <Panel index="06" title="Historical epochs">
          <DataTable
            caption="Recent epochs"
            columns={[
              { key: "epoch_number", label: "Epoch", align: "right" },
              { key: "starts_at", label: "Opened" },
              { key: "ends_at", label: "Closed" },
              { key: "status", label: "Status" },
            ]}
            {...es}
          />
        </Panel>

        <Panel index="07" title="Mining documentation">
          <div className="prose">
            <ul>
              <li>
                Challenges are versioned. A solution always references the exact
                version it was scored against.
              </li>
              <li>
                Evaluation is reproducible: the same input and validator give
                the same score for everyone.
              </li>
              <li>
                Duplicate and near-duplicate submissions are detected and not
                rewarded twice.
              </li>
              <li>
                Disputes go to independent reviewers who must disclose conflicts
                of interest.
              </li>
              <li>
                Verification records are public; hidden test data stays private
                until the epoch closes.
              </li>
            </ul>
          </div>
        </Panel>
      </div>
    </div>
  );
}
