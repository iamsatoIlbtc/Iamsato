"use client";

import { useActionState } from "react";
import { Button, Field, Notice } from "@/components/ui";
import {
  createPost,
  createThread,
  reportContent,
  type ForumState,
} from "./actions";

const none: ForumState = {};

export function NewThreadForm({
  categories,
}: {
  categories: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(createThread, none);
  return (
    <form action={action} className="stack-4">
      <div className="ilb-field">
        <label className="ilb-field__label" htmlFor="thread-category">
          Category
        </label>
        <select
          id="thread-category"
          name="category_id"
          className="ilb-field__control"
          required
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <Field
        label="Title"
        name="title"
        required
        minLength={3}
        maxLength={160}
      />
      <Field
        label="Message"
        name="body_md"
        multiline
        rows={8}
        required
        maxLength={20000}
        hint="Plain text. Line breaks are kept."
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Posting" : "Start thread"}
      </Button>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
    </form>
  );
}

export function ReplyForm({ threadId }: { threadId: string }) {
  const [state, action, pending] = useActionState(createPost, none);
  return (
    <form action={action} className="stack-4" key={state.ok ? "sent" : "draft"}>
      <input type="hidden" name="thread_id" value={threadId} />
      <Field
        label="Your reply"
        name="body_md"
        multiline
        rows={6}
        required
        maxLength={20000}
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Posting" : "Post reply"}
      </Button>
      {state.error ? <Notice kind="error">{state.error}</Notice> : null}
      {state.ok ? <Notice kind="success">{state.message}</Notice> : null}
    </form>
  );
}

export function ReportForm({
  target,
  id,
}: {
  target: "thread" | "post";
  id: string;
}) {
  const [state, action, pending] = useActionState(reportContent, none);
  return (
    <details>
      <summary>Report</summary>
      <form action={action} className="stack-3">
        <input
          type="hidden"
          name={target === "thread" ? "thread_id" : "post_id"}
          value={id}
        />
        <Field
          label="What is wrong?"
          name="reason"
          multiline
          rows={3}
          required
          minLength={5}
          maxLength={1000}
        />
        <Button type="submit" variant="secondary" size="sm" disabled={pending}>
          {pending ? "Sending" : "Send report"}
        </Button>
        {state.error ? <Notice kind="error">{state.error}</Notice> : null}
        {state.ok ? <Notice kind="success">{state.message}</Notice> : null}
      </form>
    </details>
  );
}
