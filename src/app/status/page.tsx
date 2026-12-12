import type { Metadata } from "next";
import { Dossier } from "@/components/site/Dossier";
import { PageHeader } from "@/components/site/PageHeader";
import { checkHealth, type CheckState } from "@/lib/health";

export const metadata: Metadata = { title: "Status" };
export const dynamic = "force-dynamic";

const WORD: Record<CheckState, string> = {
  ok: "Working",
  degraded: "Degraded",
  down: "Down",
  off: "Off",
};

export default async function StatusPage() {
  const h = await checkHealth();
  const headline =
    h.status === "ok"
      ? "Everything we can check is working."
      : h.status === "degraded"
        ? "Something is running late or incomplete."
        : "The database cannot be read.";
  return (
    <Dossier>
      <div className="page">
        <PageHeader
          scene={false}
          index="SYSTEM / STATUS"
          title="Status"
          lede="Live checks of the public services, read straight from the database. Testnet only."
        />
        <section aria-labelledby="overall" style={{ maxWidth: 760 }}>
          <h2 id="overall" className="heading-1">
            {headline}
          </h2>
          <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: "var(--space-3)" }}>
            {h.checks.map((c) => (
              <li key={c.id}>
                <strong>{c.label}: </strong>
                {WORD[c.state]}. {c.detail}
              </li>
            ))}
          </ul>
          <p className="body-sm">
            Checked {new Date(h.checked_at).toUTCString()}. The same data is at{" "}
            <a href="/api/health">/api/health</a>.
          </p>
        </section>
      </div>
    </Dossier>
  );
}
