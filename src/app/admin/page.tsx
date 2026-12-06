import type { Metadata } from "next";
import { Notice, Panel, StateBlock } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";

export const metadata: Metadata = {
  title: "Administration",
  robots: { index: false, follow: false },
};

const AREAS = [
  "Manage challenges",
  "Manage mining epochs",
  "Manage research categories",
  "Review submissions",
  "Manage disputes",
  "Moderate forum",
  "Review registered agents",
  "Manage announcements",
  "Monitor treasury",
  "View system logs",
  "Configure rate limits",
  "Audit administrative activity",
  "Emergency pause controls",
];

export default function AdminPage() {
  return (
    <div className="page">
      <PageHeader
        index="18 / ADMIN"
        title="Administration"
        lede="Restricted. Operators only."
      />
      <div className="stack-6">
        <Notice kind="error" title="Access denied.">
          Administration requires a signed-in profile with the admin role.
          Nothing is shown and no controls are rendered.
        </Notice>
        <Panel index="01" title="Scope" tone="alert">
          <StateBlock kind="empty" title="Locked">
            Restricted areas: {AREAS.join("; ")}. Every administrative action is
            written to the audit log.
          </StateBlock>
        </Panel>
      </div>
    </div>
  );
}
