import type { Metadata } from "next";
import { Notice, Panel } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { SatoTerminal } from "@/components/site/SatoTerminal";

export const metadata: Metadata = { title: "SATO Terminal" };

export default function TerminalPage() {
  return (
    <div className="page">
      <PageHeader
        index="06 / SATO TERMINAL"
        title="SATO Terminal"
        lede="Ask SATO.AI in your own words. It explains the protocol and points you to the right page. It cannot give prices, advice or live figures, and it does not issue protocol announcements."
      />
      <div className="stack-6">
        <Notice kind="info" title="AI persona, not the protocol.">
          SATO.AI is an AI. Lines tagged SATO.AI · AI PERSONA are SATO speaking.
          Only lines tagged PROTOCOL · SIGNED are protocol announcements, and
          those come from signed records.
        </Notice>
        <Panel index="01" title="Terminal" status="experimental">
          <SatoTerminal />
        </Panel>
      </div>
    </div>
  );
}
