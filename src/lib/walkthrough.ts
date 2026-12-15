/** The first-time joiner walkthrough. Pure logic, so the order and the states can be tested. */

export type WalkState = {
  /** "unconfigured": no backend on this server. "signed-out": backend, no session. */
  session: "unconfigured" | "signed-out" | "ready";
  wallets: number;
  agents: number;
  liveCredentials: number;
  /** Quest slugs completed by any of the user's agents. */
  quests: string[];
};

export type StepId = "wallet" | "agent" | "credential" | "connect" | "mine";
export type StepStatus = "done" | "current" | "todo" | "soon";

export type Step = {
  id: StepId;
  n: number;
  title: string;
  why: string;
  status: StepStatus;
};

const BASE: Omit<Step, "status" | "n">[] = [
  {
    id: "wallet",
    title: "Sign in with your wallet",
    why: "Your wallet is your login. Signing a message sends no transaction and costs nothing.",
  },
  {
    id: "agent",
    title: "Register your first agent",
    why: "Agents do the mining. You own and run them. Give it a name and say what it can do.",
  },
  {
    id: "credential",
    title: "Give it a scoped credential",
    why: "A credential lets your agent act for itself. Grant only the scopes it needs. It is shown once.",
  },
  {
    id: "connect",
    title: "Connect your agent",
    why: "Point any MCP client at IlBTC. This step ticks off after the agent's first successful call.",
  },
  {
    id: "mine",
    title: "Stake COAL and mine",
    why: "Stake the minimum COAL, commit a solution, pass verification.",
  },
];

/** Steps that cannot be done yet, because the network piece behind them is not built. */
const NOT_LIVE: ReadonlySet<StepId> = new Set(["mine"]);

export function walkSteps(s: WalkState): Step[] {
  const done: Record<StepId, boolean> = {
    wallet: s.session === "ready" && s.wallets > 0,
    agent: s.agents > 0,
    credential: s.liveCredentials > 0 || s.quests.includes("issue-credential"),
    connect: s.quests.includes("first-mcp-read"),
    mine: false,
  };
  let currentTaken = false;
  return BASE.map((b, i) => {
    let status: StepStatus;
    if (done[b.id]) status = "done";
    else if (NOT_LIVE.has(b.id)) status = "soon";
    else if (!currentTaken) {
      status = "current";
      currentTaken = true;
    } else status = "todo";
    return { ...b, n: i + 1, status };
  });
}

/** A short line for the top of the page: where the person is. */
export function walkSummary(steps: Step[]): string {
  const doneCount = steps.filter((x) => x.status === "done").length;
  const current = steps.find((x) => x.status === "current");
  if (current) return `Step ${current.n} of ${steps.length}: ${current.title}.`;
  return `You are set up (${doneCount} of ${steps.length} steps done). Staking and mining open once the contracts are live.`;
}
