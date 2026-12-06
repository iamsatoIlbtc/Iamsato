/** Wallet address helpers. Addresses are stored lower-case; checksum display is a UI concern. */
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function normaliseAddress(input: string): string | null {
  // Accept a bare address or a CAIP-10 style "eip155:<chain>:<address>"; the address is the last part.
  const last = input.trim().split(":").pop() ?? "";
  return ADDRESS.test(last) ? last.toLowerCase() : null;
}

/**
 * Supabase Web3 sign-in identities carry the address in different places depending on the
 * provider version (`address`, `custom_claims.address`, or a `sub` such as "eip155:1:0x…").
 * Look in each and accept only a well-formed 20-byte hex address.
 */
export function addressFromIdentity(identity: {
  identity_data?: Record<string, unknown> | null;
}): string | null {
  const d = identity.identity_data ?? {};
  const claims = (d.custom_claims ?? {}) as Record<string, unknown>;
  for (const v of [claims.address, d.address, d.sub]) {
    if (typeof v === "string") {
      const a = normaliseAddress(v);
      if (a) return a;
    }
  }
  return null;
}

export function shortAddress(address: string): string {
  return address.length > 12
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : address;
}
