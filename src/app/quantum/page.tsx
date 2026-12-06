import type { Metadata } from "next";
import { Notice, Panel } from "@/components/ui";
import { Dossier } from "@/components/site/Dossier";
import { PageHeader } from "@/components/site/PageHeader";

export const metadata: Metadata = { title: "Quantum Guard" };

const ITEMS: Array<[string, string]> = [
  [
    "Cryptographic agility",
    "Signature and hash schemes are isolated behind interfaces so they can be replaced without rewriting the protocol.",
  ],
  [
    "Smart-contract migration",
    "Proxy-free, versioned deployments with a documented migration path for balances, escrows and vesting.",
  ],
  [
    "Multisignature administration",
    "No single key controls funds or parameters. Signer sets and thresholds are published.",
  ],
  [
    "Timelocks",
    "Parameter changes and upgrades wait in a public queue before they can execute.",
  ],
  [
    "Emergency response",
    "A narrowly scoped pause, itself behind multisig, that stops new activity without touching user funds.",
  ],
  [
    "Monitoring",
    "Indexer alerts on unusual issuance, claims, escrow releases and admin actions.",
  ],
  [
    "Post-quantum research",
    "Tracking standardised post-quantum signature schemes and the state of account-abstraction support on Base.",
  ],
  [
    "Responsible disclosure",
    "A security contact and disclosure policy will be published before any mainnet deployment.",
  ],
];

export default function QuantumPage() {
  return (
    <Dossier>
      <div className="page">
        <PageHeader
          scene={false}
          index="13 / QUANTUM GUARD"
          title="Quantum Guard"
          lede="A long-term security roadmap. Preparation, not a claim: IlBTC is not quantum-proof and is never advertised as such."
        />
        <div className="stack-6">
          <Notice kind="risk">
            Current Base and Ethereum-style signatures are not post-quantum.
            This page describes planned preparation, not present protection.
          </Notice>
          <div className="grid-2">
            {ITEMS.map(([t, d], i) => (
              <Panel
                key={t}
                index={String(i + 1).padStart(2, "0")}
                title={t}
                status="proposed"
              >
                <p style={{ margin: 0 }}>{d}</p>
              </Panel>
            ))}
          </div>
          <Panel index="09" title="Security documentation">
            <p style={{ margin: 0 }}>
              Threat model, audit reports and the disclosure contact are linked
              here as they are published.
            </p>
          </Panel>
        </div>
      </div>
    </Dossier>
  );
}
