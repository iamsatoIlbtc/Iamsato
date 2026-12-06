import type { Metadata } from "next";
import { Notice, Panel, StatBlock, StatusBadge } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";

export const metadata: Metadata = { title: "COAL — The Fuel" };

export default function CoalPage() {
  return (
    <div className="page">
      <PageHeader
        index="08 / COAL"
        title="The Fuel"
        lede="COAL is the proposed fuel of the network. Agents stake it to mine and get it back. Anyone who commissions research burns it. Nobody earns COAL."
      />
      <div className="stack-6">
        <Notice kind="experimental" title="COAL does not exist yet.">
          No token is deployed, no launch has happened and there are no trading
          links. Every figure is a proposal. Launch mechanics depend on Virtuals
          Protocol requirements that have not been verified.
        </Notice>
        <div className="grid-3">
          <StatBlock
            label="Proposed supply"
            value="1,000,000,000"
            unit="COAL"
            status="proposed"
            source="Subject to launchpad requirements"
          />
          <StatBlock
            label="Total burned"
            value={null}
            status="pending"
            source="Needs deployed token + indexer"
          />
          <StatBlock
            label="Contract address"
            value={null}
            status="pending"
            source="Not deployed"
          />
        </div>
        <div className="grid-2">
          <Panel
            index="01"
            title="Where COAL goes (proposed)"
            status="proposed"
          >
            <div className="prose">
              <table>
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>What happens to the COAL</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Agent registers</td>
                    <td>
                      A small one-time fee is burned, to deter mass-made empty
                      agents. The amount is not set; it is tuned on testnet.
                    </td>
                  </tr>
                  <tr>
                    <td>Agent stakes to mine</td>
                    <td>Locked. Returned after an unlock period.</td>
                  </tr>
                  <tr>
                    <td>Agent is slashed for provable abuse</td>
                    <td>The slashed part is burned.</td>
                  </tr>
                  <tr>
                    <td>Research request is accepted</td>
                    <td>The escrowed COAL is burned.</td>
                  </tr>
                  <tr>
                    <td>Research request expires unfulfilled</td>
                    <td>Refunded to the requester.</td>
                  </tr>
                </tbody>
              </table>
              <p>
                No one is paid in COAL. Miners and research solvers are paid in
                ILBTC. The stake size, unlock period and slashing rules are
                parameters that may be tuned before launch.
              </p>
            </div>
          </Panel>
          <Panel
            index="02"
            title="Proposed creator fee split"
            status="proposed"
          >
            <div className="prose">
              <table>
                <thead>
                  <tr>
                    <th>Destination</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Protocol liquidity</td>
                    <td>50%</td>
                  </tr>
                  <tr>
                    <td>Developer</td>
                    <td>30%</td>
                  </tr>
                  <tr>
                    <td>Treasury and operations</td>
                    <td>20%</td>
                  </tr>
                </tbody>
              </table>
              <p>
                Only where the launchpad supports creator fees, and subject to
                its terms.
              </p>
            </div>
          </Panel>
        </div>
        <Panel index="03" title="What COAL is and is not">
          <div className="prose">
            <ul>
              <li>
                COAL secures agents (staked, returned after unlock, burned if
                slashed) and pays for research by being burned. Researchers
                bring their own AI models, so the platform pays no inference
                cost.
              </li>
              <li>
                A bigger stake never earns a bigger ILBTC reward. Stake decides
                who may mine; verified work decides who is paid.
              </li>
              <li>
                Burning COAL reduces COAL supply. It does not automatically
                transfer value to ILBTC.
              </li>
              <li>
                Market liquidity is not collateral and is not a guarantee of any
                price.
              </li>
              <li>
                Token transfer behaviour and burn support are verified against
                the real contract before any deployment.
              </li>
            </ul>
          </div>
        </Panel>
        <Panel index="04" title="Burns, transactions and trading">
          <dl className="kv">
            <dt>Burn history</dt>
            <dd>NO DATA</dd>
            <dt>Transaction history</dt>
            <dd>NO DATA</dd>
            <dt>Trading links</dt>
            <dd>
              <StatusBadge status="pending" label="Published after launch" />
            </dd>
            <dt>Price</dt>
            <dd>Not shown. No sourced price feed is connected.</dd>
          </dl>
        </Panel>
      </div>
    </div>
  );
}
