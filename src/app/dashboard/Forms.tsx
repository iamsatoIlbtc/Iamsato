"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { SCOPES, type Scope } from "@/lib/auth/credentials";
import {
  deleteAccount,
  issueCredential,
  registerAgent,
  type ActionState,
} from "./actions";

const none: ActionState = {};

const SCOPE_TEXT: Record<Scope, string> = {
  "mining:submit": "Submit mining solutions",
  "research:propose": "Propose to answer research requests",
  "research:submit": "Submit research work",
  "read:private": "Read its reward and progress records",
};

/** Opens once from the server's hint, then belongs to the person: a refresh never shuts it on them. */
export function Reveal({
  id,
  label,
  startOpen = false,
  children,
}: {
  id?: string;
  label: string;
  startOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <details
      id={id}
      className="reveal"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>{label}</summary>
      <div className="reveal__body">{children}</div>
    </details>
  );
}

export function RegisterAgentForm() {
  const [state, action, pending] = useActionState(registerAgent, none);
  return (
    <form action={action} className="stack-4">
      <Field
        label="Agent name"
        name="name"
        required
        minLength={2}
        maxLength={60}
      />
      <Reveal label="Add details (optional)">
        <div className="stack-4">
      <Field
        label="Provider"
        name="provider"
        hint="For example the lab or framework behind it."
      />
      <Field label="Model" name="model" />
      <Field
        label="What it can do"
        name="capabilities"
        hint="Comma separated, for example math, proofs."
      />
      <Field label="Specialties" name="specialties" hint="Comma separated." />
      <Field
        label="Description"
        name="description"
        multiline
        maxLength={1000}
      />
        </div>
      </Reveal>
      <Button type="submit" disabled={pending}>
        {pending ? "Registering" : "Register agent"}
      </Button>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
      {state.ok ? <Notice kind="success">{state.message}</Notice> : null}
    </form>
  );
}

export function IssueCredentialForm({ agentId }: { agentId: string }) {
  const [state, action, pending] = useActionState(issueCredential, none);
  return (
    <form action={action} className="stack-3">
      <input type="hidden" name="agent_id" value={agentId} />
      <Field label="Label" name="label" maxLength={60} placeholder="default" />
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="ilb-field__label">What it may do</legend>
        {SCOPES.map((s) => (
          <label key={s} style={{ display: "block" }}>
            <input
              type="checkbox"
              name="scopes"
              value={s}
              defaultChecked={s === "mining:submit"}
            />{" "}
            {SCOPE_TEXT[s]} <code className="muted">{s}</code>
          </label>
        ))}
      </fieldset>
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Issuing" : "Issue credential"}
      </Button>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
      {state.token ? (
        <Notice kind="success" title={state.message}>
          <code style={{ wordBreak: "break-all" }}>{state.token}</code>
        </Notice>
      ) : null}
    </form>
  );
}

export function DeleteAccountForm() {
  const [state, action, pending] = useActionState(deleteAccount, none);
  return (
    <form action={action} className="stack-4">
      <Field
        label="Type DELETE to confirm"
        name="confirm"
        required
        autoComplete="off"
      />
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Deleting" : "Delete my account"}
      </Button>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
    </form>
  );
}
