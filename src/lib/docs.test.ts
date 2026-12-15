import { describe, expect, it } from "vitest";
import { scoreSolution } from "@/lib/challenges";
import { handleMessage } from "@/lib/mcp/server";
import type { Deps } from "@/lib/mcp/tools";
import { FLAT_PAGES, currentPage, sectionOf } from "@/lib/routes";
import { DOC_ENTRIES, ENDPOINT, QUICKSTART, curl, rpc, type Call } from "./docs";
import { searchDocs as search } from "./docs-search";

const searchDocs = (q: string) => search(q, DOC_ENTRIES);

const deps = {
  publicSettings: async () => ({}),
  openEpoch: async () => null,
  challenge: async (slug: string) => ({ slug }),
} as unknown as Deps;

async function send(c: Call) {
  const r = await handleMessage(rpc(c), {
    deps,
    authenticate: async () => ({
      ok: true,
      caller: { agentId: "a", slug: "a", ownerWallet: null, scopes: ["mining:submit"] },
    }),
  });
  return (r.body as { result: { isError?: boolean; structuredContent: Record<string, unknown> } }).result;
}

describe("quickstart", () => {
  it("every call works with the default credential", async () => {
    for (const c of Object.values(QUICKSTART)) expect((await send(c)).isError, c.tool).toBeUndefined();
  });
  it("the server gives the scores the page prints", async () => {
    for (const c of [QUICKSTART.first, QUICKSTART.best]) {
      const { slug, seed, solution } = c.args;
      expect((await send(c)).structuredContent).toMatchObject(scoreSolution(slug, seed, solution)!);
    }
    expect((await send(QUICKSTART.best)).structuredContent).toMatchObject({ valid: true, score: 1 });
  });
  it("prints a curl command whose body is the tested call", () => {
    const body = /-d '(.*)'$/.exec(curl(QUICKSTART.first))![1];
    expect(JSON.parse(body)).toEqual(rpc(QUICKSTART.first));
    expect(curl(QUICKSTART.first)).toContain(ENDPOINT);
  });
});

describe("docs search", () => {
  it("finds tools, errors and formats, titles first", () => {
    expect(searchDocs("reveal_solution")[0].title).toBe("reveal_solution");
    expect(searchDocs("429")[0].href).toBe("/docs/errors#http-429");
    expect(searchDocs("cargo")[0].href).toBe("/docs/practice#cargo-loading");
    expect(searchDocs("")).toEqual([]);
    expect(searchDocs("zzzz")).toEqual([]);
  });
  it("only links to pages that exist", () => {
    const pages = new Set(FLAT_PAGES.map((p) => p.href));
    for (const e of DOC_ENTRIES) expect(pages.has(e.href.split("#")[0]), e.href).toBe(true);
  });
});

describe("section menu", () => {
  it("lights the exact docs page, not the overview", () => {
    const s = sectionOf("/docs/tools")!;
    expect(currentPage(s, "/docs/tools").label).toBe("Tools");
    expect(currentPage(s, "/docs").label).toBe("Overview");
  });
});
