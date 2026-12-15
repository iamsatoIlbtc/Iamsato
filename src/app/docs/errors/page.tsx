import type { Metadata } from "next";
import { PageHeader } from "@/components/site/PageHeader";
import { ERRORS } from "@/lib/docs";

export const metadata: Metadata = { title: "Errors" };

export default function ErrorsPage() {
  return (
    <div className="page">
      <PageHeader
        title="Errors"
        lede="What the message means and what to do about it."
      />
      <div className="docs">
        <p>
          Connection problems come back as an HTTP status. When a tool refuses,
          the reply is HTTP 200 with <code>isError: true</code> and a plain
          message.
        </p>
        {ERRORS.map((e) => (
          <article key={e.id} id={e.id} className="tool">
            <h2 className="heading-3" style={{ margin: 0 }}>
              {e.title}
            </h2>
            <p>{e.fix}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
