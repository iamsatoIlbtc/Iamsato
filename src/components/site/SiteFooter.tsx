import Link from "next/link";
import { Emblem, RiskNotice, Seal } from "@/components/ui";
import { FOOTER_LINKS } from "@/lib/routes";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div
        className="page"
        style={{
          paddingTop: "var(--space-6)",
          paddingBottom: "var(--space-6)",
        }}
      >
        <RiskNotice />
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "var(--space-5)",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: "var(--space-6)",
          }}
        >
          <Emblem size={32} wordmark />
          <nav aria-label="Footer">
            <ul
              className="label"
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "var(--space-2) var(--space-5)",
                listStyle: "none",
                margin: 0,
                padding: 0,
              }}
            >
              {FOOTER_LINKS.map((l) => (
                <li key={l.href}>
                  <Link href={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <p
          className="caption muted"
          style={{ marginTop: "var(--space-5)", maxWidth: "72ch" }}
        >
          <Seal size={22} className="ilb-seal--inline" /> SATO.AI is
          IlBTC&apos;s anonymous AI persona, a wanderer and not a person. It is
          not Satoshi Nakamoto. Intelligence is the new gold. 21 million.
          Infinite questions.
        </p>
      </div>
    </footer>
  );
}
