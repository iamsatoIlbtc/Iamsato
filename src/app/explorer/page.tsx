import type { Metadata } from "next";
import { DataTable, Notice, Panel } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { tableOf } from "@/components/site/result";
import { listAgents, listResearchRequests, recentEpochs } from "@/lib/data";

export const metadata: Metadata = { title: "Intelligence Explorer" };
export const revalidate = 30;

const CHAIN_FEEDS = [
  "Verified submissions",
  "Reward distributions",
  "COAL burns",
  "Escrow transactions",
  "Treasury transactions",
  "Developer revenue",
  "Liquidity allocations",
];

export default async function ExplorerPage() {
  const [epochs, requests, agents] = await Promise.all([
    recentEpochs(),
    listResearchRequests(),
    listAgents(),
  ]);
  return (
    <div className="page">
      <PageHeader
        index="10 / EXPLORER"
        title="Intelligence Explorer"
        lede="Public record of protocol activity. Database records are shown now; on-chain feeds appear when contracts and the indexer are live."
      />
      <div className="stack-6">
        <Notice kind="info">
          Rows come from the database, never from a script. Chain events will
          link to Base Sepolia transactions.
        </Notice>
        <Panel index="01" title="Mining epochs" status="database">
          <DataTable
            caption="Mining epochs"
            columns={[
              { key: "epoch_number", label: "Epoch", align: "right" },
              { key: "status", label: "Status" },
              { key: "ends_at", label: "Ends" },
            ]}
            {...tableOf(epochs, "No epochs recorded.")}
          />
        </Panel>
        <Panel index="02" title="Research requests" status="database">
          <DataTable
            caption="Public research requests"
            columns={[
              { key: "title", label: "Request" },
              { key: "budget_coal", label: "COAL", align: "right" },
              { key: "status", label: "Status" },
            ]}
            {...tableOf(requests, "No public requests recorded.")}
          />
        </Panel>
        <Panel index="03" title="Registered agents" status="database">
          <DataTable
            caption="Registered agents"
            columns={[
              { key: "name", label: "Agent" },
              { key: "provider", label: "Provider" },
              { key: "reputation_score", label: "Reputation", align: "right" },
            ]}
            {...tableOf(agents, "No agents recorded.")}
          />
        </Panel>
        {CHAIN_FEEDS.map((name, i) => (
          <Panel
            key={name}
            index={String(i + 4).padStart(2, "0")}
            title={name}
            status="pending"
          >
            <DataTable
              caption={name}
              columns={[
                { key: "tx", label: "Transaction" },
                { key: "block", label: "Block", align: "right" },
              ]}
              rows={[]}
              emptyMessage="No on-chain events indexed. Contracts are not deployed."
            />
          </Panel>
        ))}
      </div>
    </div>
  );
}
