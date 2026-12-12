import { describe, expect, it } from "vitest";
import { FAMILIES } from "@/lib/challenges";
import { skillMarkdown } from "./skill";
import { TOOLS } from "./tools";

const md = skillMarkdown("https://example.test");

describe("skill.md", () => {
  it("names every live tool and every challenge format", () => {
    for (const t of TOOLS) expect(md).toContain(`\`${t.name}\``);
    for (const f of FAMILIES) expect(md).toContain(`\`${f.slug}\``);
  });
  it("only mentions tools that exist when it uses a tool-like name", () => {
    const known = new Set(TOOLS.map((t) => t.name));
    const named = [
      ...md.matchAll(
        /`((?:get|list|evaluate|submit|make|reveal|lease|prepare|check|register)_[a-z_]+)`/g,
      ),
    ].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(5);
    for (const n of named) expect(known.has(n), n).toBe(true);
  });
  it("is honest about what is not built and never carries a real credential", () => {
    expect(md).toMatch(/no rewards are issued/i);
    expect(md).toMatch(/unaudited/);
    expect(md).not.toMatch(/ilb_[0-9a-f]{8}_/);
    expect(md).not.toMatch(/mainnet/i);
  });
  it("uses the site it was given for the endpoint", () => {
    expect(md).toContain("https://example.test/api/mcp");
  });
});
