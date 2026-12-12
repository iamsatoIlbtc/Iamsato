"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { updateSetting, type AdminState } from "./actions";

const none: AdminState = {};

export function SettingForm({
  name,
  label,
  hint,
  current,
}: {
  name: string;
  label: string;
  hint: string;
  current: string;
}) {
  const [state, action, pending] = useActionState(updateSetting, none);
  return (
    <form action={action} className="stack-3">
      <input type="hidden" name="key" value={name} />
      <Field
        label={label}
        name="value"
        defaultValue={current}
        inputMode="decimal"
        required
        hint={hint}
      />
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>
        {pending ? "Saving" : "Save"}
      </Button>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
      {state.ok ? <Notice kind="success">{state.message}</Notice> : null}
    </form>
  );
}
