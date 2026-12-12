"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { browserClient } from "@/lib/supabase/browser";
import {
  addWallet,
  discoverWallets,
  legacyProvider,
  type DiscoveredWallet,
  type Eip1193Provider,
} from "@/lib/wallet";
import { linkWallet } from "./actions";

export function WalletSignIn() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);

  useEffect(
    () => discoverWallets((w) => setWallets((list) => addWallet(list, w))),
    [],
  );

  function signIn(provider: Eip1193Provider | null) {
    setError(null);
    start(async () => {
      const db = browserClient();
      if (!db) return setError("The backend is not configured yet.");
      if (!provider)
        return setError("No wallet found. Install a browser wallet and retry.");
      const { error: authError } = await db.auth.signInWithWeb3({
        chain: "ethereum",
        wallet: provider as never,
        statement:
          "Sign in to IlBTC (Base Sepolia testnet). No transaction is sent.",
      });
      if (authError) return setError("The wallet sign-in was not completed.");
      const linked = await linkWallet();
      if (linked.error) return setError(linked.error);
      router.refresh();
    });
  }

  const fallback = wallets.length === 0 ? legacyProvider() : null;

  return (
    <div>
      {wallets.length > 0 ? (
        <ul
          aria-label="Detected wallets"
          style={{
            listStyle: "none",
            padding: 0,
            margin: 0,
            display: "grid",
            gap: "var(--space-2)",
          }}
        >
          {wallets.map((w) => (
            <li key={w.info.uuid}>
              <Button onClick={() => signIn(w.provider)} disabled={pending}>
                {pending ? "Waiting for wallet" : `Sign in with ${w.info.name}`}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <Button onClick={() => signIn(fallback)} disabled={pending}>
          {pending ? "Waiting for wallet" : "Sign in with wallet"}
        </Button>
      )}
      {error ? (
        <p
          role="alert"
          className="ilb-field__error"
          style={{ marginTop: "var(--space-3)" }}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
