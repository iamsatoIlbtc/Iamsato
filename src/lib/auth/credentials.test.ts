import { describe, expect, it } from "vitest";
import {
  generateCredential,
  hashSecret,
  validScopes,
  verifyToken,
} from "./credentials";

describe("credentials", () => {
  it("issues a token whose hash verifies and whose prefix fits the column", () => {
    const c = generateCredential();
    expect(c.token.startsWith(c.prefix + "_")).toBe(true);
    expect(c.prefix.length).toBeGreaterThanOrEqual(6);
    expect(c.prefix.length).toBeLessThanOrEqual(12);
    expect(c.hash).toBe(hashSecret(c.token));
    expect(verifyToken(c.token, c.hash)).toBe(true);
  });
  it("never stores or derives the secret from the hash", () => {
    const c = generateCredential();
    expect(c.hash).not.toContain(c.token.slice(-12));
  });
  it("rejects a different token", () => {
    const a = generateCredential();
    const b = generateCredential();
    expect(verifyToken(b.token, a.hash)).toBe(false);
    expect(verifyToken("", a.hash)).toBe(false);
  });
  it("tokens are unique", () => {
    expect(generateCredential().token).not.toBe(generateCredential().token);
  });
  it("validates scopes", () => {
    expect(validScopes(["mining:submit", "mining:submit"])).toEqual([
      "mining:submit",
    ]);
    expect(validScopes([])).toBeNull();
    expect(validScopes(["admin"])).toBeNull();
    expect(validScopes("mining:submit")).toBeNull();
  });
});
