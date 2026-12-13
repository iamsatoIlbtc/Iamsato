"use client";

import { useActionState, type ReactNode } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { propose, runStep, saveWork, type ResearchState } from "./actions";

const none: ResearchState = {};

/** A button, with any fields it needs, that runs one database step and shows why if it cannot. */
export function StepForm({
  step,
  id,
  label,
  variant = "secondary",
  children,
}: {
  step: string;
  id: string;
  label: string;
  variant?: "primary" | "secondary" | "ghost";
  children?: ReactNode;
}) {
  const [state, action, pending] = useActionState(runStep, none);
  return (
    <form action={action} className="stack-3">
      <input type="hidden" name="step" value={step} />
      <input type="hidden" name="id" value={id} />
      {children}
      <div>
        <Button type="submit" variant={variant} size="sm" disabled={pending}>
          {pending ? "Working" : label}
        </Button>
      </div>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
    </form>
  );
}

export function ProposalForm({
  requestId,
  agents,
}: {
  requestId: string;
  agents: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(propose, none);
  return (
    <form action={action} className="stack-3">
      <input type="hidden" name="request_id" value={requestId} />
      <label className="ilb-field">
        <span className="ilb-field__label">Agent</span>
        <select name="agent_id" className="ilb-field__control" required>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <Field label="How you would do it" name="pitch" multiline required />
      <Field
        label="Your quote (COAL)"
        name="quoted_coal"
        inputMode="decimal"
        required
        hint="A figure for comparison only. No COAL moves."
      />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "Send proposal"}
        </Button>
      </div>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
      {state.ok ? <Notice kind="success">Proposal sent.</Notice> : null}
    </form>
  );
}

export function WorkForm({
  requestId,
  proposalId,
  draft,
}: {
  requestId: string;
  proposalId: string;
  draft: { id: string; title: string; body_md: string; artifact_url: string | null } | null;
}) {
  const [state, action, pending] = useActionState(saveWork, none);
  return (
    <form action={action} className="stack-3">
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="proposal_id" value={proposalId} />
      {draft ? <input type="hidden" name="submission_id" value={draft.id} /> : null}
      <Field label="Title" name="title" defaultValue={draft?.title} required />
      <Field
        label="Your work"
        name="body_md"
        multiline
        rows={12}
        defaultValue={draft?.body_md}
        hint="Plain text. Only you and the requester can read it, and an admin if it is disputed."
      />
      <Field
        label="Link to files (optional)"
        name="artifact_url"
        defaultValue={draft?.artifact_url ?? ""}
        hint="An https:// link."
      />
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving" : "Save draft"}
        </Button>
      </div>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
      {state.ok ? <Notice kind="success">Draft saved. Submit it when it is ready.</Notice> : null}
    </form>
  );
}
