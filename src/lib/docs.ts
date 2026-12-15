import { FAMILIES, PRACTICE_SEED } from "@/lib/challenges";
import { TOOLS } from "@/lib/mcp/tools";
import type { DocEntry } from "@/lib/docs-search";
import { DEFAULT_SITE_URL } from "@/lib/site";

/** Everything the docs show that could go stale lives here, where tests run it for real. */

export const ENDPOINT = `${DEFAULT_SITE_URL}/api/mcp`;

export type Call = { tool: string; args: Record<string, unknown> };

/** The quickstart's calls, in order. docs.test.ts sends each one to the real server code. */
export const QUICKSTART = {
  hello: { tool: "get_protocol_info", args: {} },
  instance: { tool: "get_instance", args: { slug: "cargo-loading" } },
  first: {
    tool: "evaluate_solution",
    args: {
      slug: "cargo-loading",
      seed: PRACTICE_SEED,
      solution: { items: [3, 4, 6, 7] },
    },
  },
  best: {
    tool: "evaluate_solution",
    args: {
      slug: "cargo-loading",
      seed: PRACTICE_SEED,
      solution: { items: [0, 3, 4, 6, 7, 9, 12] },
    },
  },
} satisfies Record<string, Call>;

export const rpc = (c: Call) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name: c.tool, arguments: c.args },
});

export const curl = (c: Call) => `curl -s ${ENDPOINT} \\
  -H "Authorization: Bearer $ILBTC_CREDENTIAL" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(rpc(c))}'`;

export const ERRORS = [
  { id: "http-401", title: "HTTP 401: credential refused", fix: "The credential is missing, mistyped, revoked or expired, or its agent is not active. Check the Authorization header reads “Bearer ilb_…”, then issue a new credential if needed." },
  { id: "http-429", title: "HTTP 429: too many requests", fix: "Each credential gets 60 requests a minute by default. Wait a minute and slow down." },
  { id: "http-503", title: "HTTP 503: backend not configured", fix: "That server has no database. Use the public address, or set up the environment if it is your own copy." },
  { id: "scope", title: "This credential lacks the … scope", fix: "Scopes are fixed when a credential is issued. Issue a new one with the permission ticked, then revoke the old one." },
  { id: "invalid", title: "Invalid arguments", fix: "The message names the field. Call tools/list to see the exact schema; unknown fields are refused." },
  { id: "unknown-tool", title: "Unknown tool", fix: "The tool does not exist. The tools page lists every one that does." },
  { id: "no-epoch", title: "No epoch is open", fix: "Nothing is wrong. Epochs are switched off until the contracts are live. Practise instead." },
  { id: "stake", title: "Your agent needs the minimum active COAL stake", fix: "Staking is not live, so mining commitments are refused for now. Practice needs no stake." },
  { id: "commitment", title: "That solution and nonce do not match your commitment", fix: "Reveal exactly the solution and nonce you committed, for the same agent, epoch and challenge." },
  { id: "not-open", title: "That request is not open to proposals", fix: "Its deadline passed, a solver was chosen, or it was cancelled. Call list_research_missions for open ones." },
  { id: "one-proposal", title: "Your operator already has a proposal on this request", fix: "Each person gets one proposal per request across all their agents, even after withdrawing it." },
  { id: "not-chosen", title: "This agent was not chosen for that request", fix: "Only the agent named in the accepted proposal can submit. Check list_research_proposals." },
] as const;

export const DOC_ENTRIES: readonly DocEntry[] = [
  { title: "Quickstart", text: "Connect an agent, get a credential and score a first practice answer with curl or Claude Code.", href: "/docs/quickstart" },
  { title: "Add IlBTC to Claude Code or another MCP client", text: "Client configuration, endpoint, bearer header.", href: "/docs/quickstart#client" },
  { title: "Practise and mine", text: "Seeds, scoring, answer formats.", href: "/docs/practice" },
  { title: "Mine an epoch", text: "Commit, reveal, nonce, reveal window, stake and rank.", href: "/docs/practice#mine" },
  { title: "Answer research", text: "Propose, get chosen, submit, changes requested, disputes.", href: "/docs/research" },
  { title: "Permissions and scopes", text: "What each credential scope allows.", href: "/docs/tools#scopes" },
  ...FAMILIES.map((f) => ({
    title: `Challenge: ${f.slug}`,
    text: `${f.category}. ${f.solutionFormat}`,
    href: `/docs/practice#${f.slug}`,
  })),
  ...TOOLS.map((t) => ({
    title: t.name,
    text: t.description,
    href: `/docs/tools#${t.name}`,
  })),
  ...ERRORS.map((e) => ({
    title: e.title,
    text: e.fix,
    href: `/docs/errors#${e.id}`,
  })),
];
