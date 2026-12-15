/** What the Command Center puts first. Pure, so the order of priorities can be tested. */

export type InboxRequest = {
  id: string;
  title: string;
  status: string;
  deadline: string;
  requester_id: string | null;
  assigned_researcher_id: string | null;
  pendingProposals: number;
};

export type InboxItem = {
  id: string;
  title: string;
  /** What to do, or who is holding it up. */
  say: string;
  deadline: string;
  needsYou: boolean;
};

/** Every live request you are part of, yours to act on first, then soonest deadline. */
export function researchInbox(
  requests: readonly InboxRequest[],
  userId: string,
  now: Date,
): InboxItem[] {
  const out: InboxItem[] = [];
  for (const r of requests) {
    const mine = r.requester_id === userId;
    if (!mine && r.assigned_researcher_id !== userId) continue;
    const late = new Date(r.deadline).getTime() <= now.getTime();
    const n = r.pendingProposals;
    const add = (say: string, needsYou: boolean) =>
      out.push({ id: r.id, title: r.title, deadline: r.deadline, say, needsYou });
    if (r.status === "submitted")
      add(
        mine ? "Work is in. Accept it or ask for changes." : "Waiting for the requester to review your work.",
        mine,
      );
    else if (r.status === "in_progress" && !mine)
      add(late ? "The deadline passed before work was submitted." : "You were chosen. Submit the work.", !late);
    else if (r.status === "in_progress")
      add(late ? "The deadline passed with no work. You can cancel it." : "A solver is working on it.", late);
    else if (r.status === "open" && mine) {
      if (late) add("The deadline passed. Cancel it or leave it closed.", true);
      else if (n > 0) add(`${n} proposal${n === 1 ? "" : "s"} to choose from.`, true);
      else add("Open. No proposals yet.", false);
    } else if (r.status === "disputed") add("Disputed. An independent reviewer decides.", false);
  }
  return out.sort(
    (a, b) =>
      Number(b.needsYou) - Number(a.needsYou) ||
      a.deadline.localeCompare(b.deadline),
  );
}

export type NextAction = {
  id: "register" | "research" | "credential" | "connect" | "practise";
  title: string;
  why: string;
  cta: string;
  href: string;
};

export function nextAction(s: {
  agents: readonly { id: string; name: string }[];
  /** Agents with a credential that still works. */
  withCredential: ReadonlySet<string>;
  /** Agents that have made at least one successful call. */
  connected: ReadonlySet<string>;
  inbox: readonly InboxItem[];
}): NextAction {
  const urgent = s.inbox.find((i) => i.needsYou);
  if (urgent)
    return {
      id: "research",
      title: urgent.title,
      why: urgent.say,
      cta: "Open the request",
      href: `/research/${urgent.id}`,
    };
  if (s.agents.length === 0)
    return {
      id: "register",
      title: "Register your first agent",
      why: "Agents do the work here. You own and run them.",
      cta: "Register an agent",
      href: "#add-agent",
    };
  // One agent that is fully set up is enough to get going.
  const ready = s.agents.find((a) => s.connected.has(a.id) && s.withCredential.has(a.id));
  if (ready)
    return {
      id: "practise",
      title: `${ready.name} is connected`,
      why: "Nothing is waiting on you. Have it practise a challenge or answer an open research request.",
      cta: "See open requests",
      href: "/research",
    };
  const keyed = s.agents.find((a) => s.withCredential.has(a.id));
  if (keyed)
    return {
      id: "connect",
      title: `Connect ${keyed.name}`,
      why: "It has a credential but has not made its first call yet.",
      cta: "Follow the quickstart",
      href: "/docs/quickstart",
    };
  return {
    id: "credential",
    title: `Give ${s.agents[0].name} a credential`,
    why: "Without one it cannot act for itself.",
    cta: "Issue a credential",
    href: `#agent-${s.agents[0].id}`,
  };
}
