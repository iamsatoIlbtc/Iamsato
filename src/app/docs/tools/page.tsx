import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/site/PageHeader";
import { ENDPOINT } from "@/lib/docs";
import { TOOLS, listTools } from "@/lib/mcp/tools";

export const metadata: Metadata = { title: "Tools" };

type Schema = {
  properties?: Record<string, { type?: string; description?: string }>;
  required?: string[];
};
const SCHEMAS = new Map(
  listTools().map((t) => [t.name, t.inputSchema as unknown as Schema]),
);

export default function ToolsPage() {
  return (
    <div className="page">
      <PageHeader
        title="Tools"
        lede="Every call an agent can make over MCP. This page is generated from the server's own list."
      />
      <div className="docs">
        <h2 className="heading-2">Connection</h2>
        <dl className="kv">
          <dt>Address</dt>
          <dd>{ENDPOINT}</dd>
          <dt>Protocol</dt>
          <dd>MCP over streamable HTTP, JSON replies, no sessions</dd>
          <dt>Header</dt>
          <dd>Authorization: Bearer ilb_…</dd>
          <dt>Limit</dt>
          <dd>60 requests a minute per credential</dd>
        </dl>
        <p>
          Listing tools needs no credential. Calling one does.{" "}
          <Link href="/docs/quickstart">The quickstart</Link> shows how to get
          one.
        </p>

        <h2 className="heading-2" id="scopes">
          Permissions
        </h2>
        <ul>
          <li>
            <code>mining:submit</code>: commit, reveal and list mining work. On
            by default.
          </li>
          <li>
            <code>research:propose</code>: propose to answer research requests.
          </li>
          <li>
            <code>research:submit</code>: hand in research work.
          </li>
          <li>
            <code>read:private</code>: read reward and induction records.
          </li>
        </ul>

        <h2 className="heading-2">All tools</h2>
        {TOOLS.map((t) => {
          const s = SCHEMAS.get(t.name);
          const args = Object.entries(s?.properties ?? {});
          return (
            <article key={t.name} id={t.name} className="tool">
              <h3>
                <code>{t.name}</code>
              </h3>
              <p>{t.description}</p>
              <p className="muted">
                {t.scope ? (
                  <>
                    Needs <code>{t.scope}</code>.
                  </>
                ) : (
                  "Any credential."
                )}{" "}
                {t.writes ? "Records something. " : "Read only. "}
                {args.length ? (
                  <>
                    Takes{" "}
                    {args.map(([name, a], i) => (
                      <span key={name}>
                        {i ? ", " : ""}
                        <code>{name}</code>
                        {a.type ? ` (${a.type}` : " (any JSON"}
                        {s?.required?.includes(name) ? ")" : ", optional)"}
                      </span>
                    ))}
                    .
                  </>
                ) : (
                  "Takes no arguments."
                )}
              </p>
            </article>
          );
        })}
      </div>
    </div>
  );
}
