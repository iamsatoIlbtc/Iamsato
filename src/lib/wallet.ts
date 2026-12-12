/**
 * Wallet discovery by EIP-6963 (multi-wallet), with the old window.ethereum as a fallback.
 * Nothing here talks to a wallet until the member picks one; discovery only listens for announcements.
 */

export type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] | object }) => Promise<unknown>;
};

export type WalletInfo = {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
};

export type DiscoveredWallet = { info: WalletInfo; provider: Eip1193Provider };

const DATA_IMAGE = /^data:image\/(png|svg\+xml|webp|jpeg|gif);/;

/** Validates an EIP-6963 announcement detail. Returns null when it is malformed or unsafe. */
export function parseAnnouncement(detail: unknown): DiscoveredWallet | null {
  if (!detail || typeof detail !== "object") return null;
  const d = detail as { info?: Partial<WalletInfo>; provider?: Partial<Eip1193Provider> };
  const i = d.info;
  if (!i || typeof i.uuid !== "string" || !i.uuid) return null;
  if (typeof i.name !== "string" || !i.name.trim()) return null;
  if (typeof i.rdns !== "string" || !i.rdns) return null;
  if (!d.provider || typeof d.provider.request !== "function") return null;
  // Icons arrive as data URIs from the wallet; anything else is dropped rather than loaded.
  const icon = typeof i.icon === "string" && DATA_IMAGE.test(i.icon) ? i.icon : "";
  return {
    info: { uuid: i.uuid, name: i.name.trim().slice(0, 60), icon, rdns: i.rdns },
    provider: d.provider as Eip1193Provider,
  };
}

/** Adds a wallet to a list, one entry per wallet id, keeping the first announcement. */
export function addWallet(list: DiscoveredWallet[], w: DiscoveredWallet): DiscoveredWallet[] {
  return list.some((x) => x.info.uuid === w.info.uuid) ? list : [...list, w];
}

/** Starts listening. Returns a stop function. Safe to call on the server (does nothing). */
export function discoverWallets(onWallet: (w: DiscoveredWallet) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (e: Event) => {
    const w = parseAnnouncement((e as CustomEvent).detail);
    if (w) onWallet(w);
  };
  window.addEventListener("eip6963:announceProvider", handler);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  return () => window.removeEventListener("eip6963:announceProvider", handler);
}

/** The legacy injected provider, for wallets that do not announce themselves. */
export function legacyProvider(): Eip1193Provider | null {
  if (typeof window === "undefined") return null;
  const eth = (window as { ethereum?: Eip1193Provider }).ethereum;
  return eth && typeof eth.request === "function" ? eth : null;
}
