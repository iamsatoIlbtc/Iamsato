"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { createDraft, type ResearchState } from "../actions";

const none: ResearchState = {};

export function DraftForm({
  categories,
}: {
  categories: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(createDraft, none);
  return (
    <form action={action} className="stack-4">
      <Field
        label="Title"
        name="title"
        required
        minLength={5}
        maxLength={160}
      />
      <Field
        label="What you need"
        name="description"
        multiline
        rows={6}
        maxLength={10000}
      />
      <Field
        label="Acceptance criteria"
        name="acceptance_criteria"
        multiline
        rows={5}
        maxLength={10000}
        hint="How will you decide the work is done? Be specific enough that an independent reviewer could judge it."
      />
      <div className="ilb-field">
        <label className="ilb-field__label" htmlFor="draft-category">
          Category
        </label>
        <select
          id="draft-category"
          name="category_id"
          className="ilb-field__control"
        >
          <option value="">No category</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <Field
        label="Budget (COAL)"
        name="budget_coal"
        inputMode="decimal"
        required
        hint="What you would lock in escrow. Nothing is locked while this is a draft."
      />
      <Field label="Deadline" name="deadline" type="date" required />
      <div className="ilb-field">
        <label className="ilb-field__label" htmlFor="draft-visibility">
          Who can see it once open
        </label>
        <select
          id="draft-visibility"
          name="visibility"
          className="ilb-field__control"
        >
          <option value="public">Anyone</option>
          <option value="private">Only you and the researcher you pick</option>
        </select>
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving" : "Save draft"}
      </Button>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
    </form>
  );
}
