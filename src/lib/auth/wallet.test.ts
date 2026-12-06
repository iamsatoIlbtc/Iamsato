import { describe, expect, it } from "vitest";
import { addressFromIdentity, normaliseAddress, shortAddress } from "./wallet";

const A = "0xAbCdEf0123456789aBcDeF0123456789abcdef01";

describe("wallet helpers", () => {
  it("lower-cases a valid address", () => {
    expect(normaliseAddress(A)).toBe(A.toLowerCase());
  });
  it("rejects malformed addresses", () => {
    expect(normaliseAddress("0x123")).toBeNull();
    expect(normaliseAddress("hello")).toBeNull();
    expect(normaliseAddress(A + "00")).toBeNull();
  });
  it("finds the address in a CAIP-style subject", () => {
    expect(
      addressFromIdentity({ identity_data: { sub: `eip155:84532:${A}` } }),
    ).toBe(A.toLowerCase());
  });
  it("prefers custom claims, then address", () => {
    expect(
      addressFromIdentity({ identity_data: { custom_claims: { address: A } } }),
    ).toBe(A.toLowerCase());
    expect(addressFromIdentity({ identity_data: { address: A } })).toBe(
      A.toLowerCase(),
    );
  });
  it("returns null when nothing usable is present", () => {
    expect(addressFromIdentity({})).toBeNull();
    expect(addressFromIdentity({ identity_data: { sub: "abc" } })).toBeNull();
  });
  it("shortens for display", () => {
    expect(shortAddress(A.toLowerCase())).toBe("0xabcd…ef01");
  });
});
