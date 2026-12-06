"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { browserClient } from "@/lib/supabase/browser";
import { linkWallet } from "./actions";

export function WalletSignIn() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function signIn() {
    setError(null);
    start(async () => {
      const db = browserClient();
      if (!db) return setError("The backend is not configured yet.");
      if (!(window as { ethereum?: unknown }).ethereum)
        return setError("No wallet found. Install a browser wallet and retry.");
      const { error: authError } = await db.auth.signInWithWeb3({
        chain: "ethereum",
        statement:
          "Sign in to IlBTC (Base Sepolia testnet). No transaction is sent.",
      });
      if (authError) return setError("The wallet sign-in was not completed.");
      const linked = await linkWallet();
      if (linked.error) return setError(linked.error);
      router.refresh();
    });
  }

  return (
    <div>
      <Button onClick={signIn} disabled={pending}>
        {pending ? "Waiting for wallet" : "Sign in with wallet"}
      </Button>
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
