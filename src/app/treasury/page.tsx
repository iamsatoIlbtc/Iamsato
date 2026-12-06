import type { Metadata } from "next";
import { Notice, Panel, StatBlock, StateBlock } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";

export const metadata: Metadata = { title: "The People's Ledger" };

export default function TreasuryPage() {
  return (
    <div className="page">
      <PageHeader
        index="11 / TREASURY"
        title="The People's Ledger"
        lede="Public financial transparency: every wallet, allocation and spend, published and linked to the chain."
      />
      <div className="stack-6">
        <Notice kind="experimental" title="No treasury exists yet.">
          No wallets, multisig or funds are configured. Balances appear here
          only when read from verified on-chain addresses.
        </Notice>
        <div className="grid-3">
          <StatBlock
            label="Treasury wallet"
            value={null}
            status="pending"
            source="Not configured"
          />
          <StatBlock
            label="Developer allocation"
            value={null}
            status="pending"
            source="Not configured"
          />
          <StatBlock
            label="Protocol liquidity"
            value={null}
            status="pending"
            source="Not configured"
          />
          <StatBlock
            label="Research COAL in escrow"
            value={null}
            status="pending"
            source="No escrow contract"
          />
          <StatBlock
            label="COAL burned"
            value={null}
            status="pending"
            source="No token contract"
          />
          <StatBlock
            label="Founder vesting"
            value={null}
            status="pending"
            source="No vesting contract"
          />
        </div>
        <div className="grid-2">
          <Panel index="01" title="Multisig configuration" status="proposed">
            <div className="prose">
              <p>
                Proposed: administration through a multisignature wallet behind
                a governance timelock, with signer set, threshold and every
                change published here. Not configured.
              </p>
            </div>
          </Panel>
          <Panel index="02" title="Spending proposals" status="pending">
            <StateBlock kind="empty" title="No proposals">
              Published spending proposals will be listed with their status and
              on-chain execution.
            </StateBlock>
          </Panel>
        </div>
        <Panel index="03" title="Transaction records" status="pending">
          <StateBlock kind="empty">
            No treasury transactions have been indexed.
          </StateBlock>
        </Panel>
      </div>
    </div>
  );
}
