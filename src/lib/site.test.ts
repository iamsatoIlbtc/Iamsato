import { describe, expect, it } from "vitest";
import { DISALLOWED_PATHS, sitemapPaths, siteUrl } from "./site";
import {
  addWallet,
  parseAnnouncement,
  type DiscoveredWallet,
} from "./wallet";

describe("siteUrl", () => {
  it("falls back to the live site and trims trailing slashes", () => {
    expect(siteUrl("")).toBe("https://ilbtclabs.vercel.app");
    expect(siteUrl(undefined)).toBe("https://ilbtclabs.vercel.app");
    expect(siteUrl("https://example.org//")).toBe("https://example.org");
  });
});

describe("sitemapPaths", () => {
  it("lists the tour pages once and never a blocked path", () => {
    const paths = sitemapPaths();
    expect(paths).toContain("/");
    expect(paths).toContain("/whitepaper");
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths)
      expect(DISALLOWED_PATHS.some((d) => p.startsWith(d))).toBe(false);
  });
});

const good = {
  info: { uuid: "a-1", name: "Test Wallet", icon: "data:image/svg+xml;base64,AAAA", rdns: "io.test" },
  provider: { request: async () => null },
};

describe("EIP-6963 announcements", () => {
  it("accepts a well-formed announcement", () => {
    expect(parseAnnouncement(good)?.info.name).toBe("Test Wallet");
  });
  it("rejects malformed details", () => {
    expect(parseAnnouncement(null)).toBeNull();
    expect(parseAnnouncement({})).toBeNull();
    expect(parseAnnouncement({ ...good, provider: {} })).toBeNull();
    expect(parseAnnouncement({ ...good, info: { ...good.info, uuid: "" } })).toBeNull();
    expect(parseAnnouncement({ ...good, info: { ...good.info, name: "  " } })).toBeNull();
  });
  it("drops icons that are not data images", () => {
    const w = parseAnnouncement({ ...good, info: { ...good.info, icon: "https://evil.example/x.png" } });
    expect(w?.info.icon).toBe("");
  });
  it("keeps one entry per wallet id", () => {
    const w = parseAnnouncement(good) as DiscoveredWallet;
    expect(addWallet(addWallet([], w), w)).toHaveLength(1);
  });
});
