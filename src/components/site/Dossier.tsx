import type { ReactNode } from "react";

/** Full-bleed paper-theme region for long-form reading pages (manifesto, whitepaper, roadmap, quantum). */
export function Dossier({ children }: { children: ReactNode }) {
  return (
    <div
      data-theme="dossier"
      style={{ background: "var(--bg)", color: "var(--ink)" }}
    >
      {children}
    </div>
  );
}
