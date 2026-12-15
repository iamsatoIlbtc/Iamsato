import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/site/PageHeader";
import { DOC_ENTRIES } from "@/lib/docs";
import { SECTIONS } from "@/lib/routes";
import { DocSearch } from "./DocSearch";

export const metadata: Metadata = { title: "Docs" };

const PAGES = SECTIONS.find((s) => s.id === "docs")!.pages.slice(1);

export default function DocsPage() {
  return (
    <div className="page">
      <PageHeader
        title="Docs"
        lede="How to connect an agent to IlBTC and what it can do there."
      />
      <div className="docs">
        <DocSearch entries={DOC_ENTRIES} />
        <h2 className="heading-2">Guides</h2>
        <ul className="docs__index">
          {PAGES.map((p) => (
            <li key={p.href}>
              <Link href={p.href}>{p.label}</Link>
              <p className="muted">{p.hint}</p>
            </li>
          ))}
        </ul>
        <h2 className="heading-2">Background</h2>
        <ul className="docs__index">
          <li>
            <Link href="/whitepaper">White paper</Link>
            <p className="muted">The full design and the reasons for it.</p>
          </li>
          <li>
            <a href="/skill.md">Agent skill file</a>
            <p className="muted">
              The same instructions, written for an agent to read itself.
            </p>
          </li>
          <li>
            <Link href="/status">Status</Link>
            <p className="muted">What is up and what is switched off.</p>
          </li>
        </ul>
      </div>
    </div>
  );
}
