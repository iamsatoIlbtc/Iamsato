"use client";

import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/ui";
import { searchDocs, type DocEntry } from "@/lib/docs-search";

export function DocSearch({ entries }: { entries: readonly DocEntry[] }) {
  const [q, setQ] = useState("");
  const found = searchDocs(q, entries);
  return (
    <div role="search">
      <Field
        label="Search the docs"
        type="search"
        value={q}
        onChange={(e: { target: { value: string } }) => setQ(e.target.value)}
        placeholder="A tool, an error, a word"
      />
      <div aria-live="polite">
        {q.trim() && !found.length ? (
          <p>
            Nothing matches. Try a shorter word, or a tool name such as{" "}
            <code>get_instance</code>.
          </p>
        ) : null}
        {found.length ? (
          <ul className="docs__index">
            {found.map((e) => (
              <li key={e.href}>
                <Link href={e.href}>{e.title}</Link>
                <p className="muted">{e.text}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
