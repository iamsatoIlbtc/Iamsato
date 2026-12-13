# IlBTC contracts (Base Sepolia testnet only)

Status: **written and tested, not deployed, not audited.** Nothing here is on any chain. Mainnet needs an
independent audit and the owner's explicit approval.

| Contract | Job |
| --- | --- |
| `ILBTC.sol` | The one ILBTC source. 21,000,000 cap in three buckets (public 19,950,000, liquidity 630,000, founder 420,000). One minter per bucket, set once. No pause, no upgrade, burning never frees issuance. |
| `EmissionSettlement.sol` | Per-epoch budgets and one-time Merkle claims after a challenge window. Mints only when a claim is delivered. |
| `COALStaking.sol` | One per chain, staking that chain's COAL. Eligibility is `active >= minStake` (default 10,000 COAL, adjustable by admin). Stake never scales a reward. Slashed COAL is burned. |
| `ResearchEscrow.sol` | Holds COAL for one research request. Accepted work burns it; otherwise it returns to the requester. It can never pay anyone else. |
| `FounderVesting.sol` | Only minter of the founder bucket. 6-month cliff, then 24 months linear. |

## Trust assumptions, stated plainly

- The **settler** publishes each epoch's reward root from off-chain verification. A wrong root can misallocate
  rewards inside that epoch's budget. It cannot exceed the budget or the cap.
- The **guardian** can void an epoch during its challenge window and can pause. It cannot move funds, mint, or
  stop withdrawals from staking.
- The **admin** (a multisig on any real deployment) can change `minStake`, `unlockDelay`, roles and unpause. It
  cannot mint, and cannot raise any ILBTC cap.
- **Arbiters** decide disputed research. They can only burn or refund a disputed escrow, never take it, never
  judge their own case, and lose that power once the timeout passes (the COAL then returns to the requester).
- **A burned escrow is not proof of real research.** One person can hold two wallets and be both requester and
  solver. Whatever pays ILBTC for research must not trigger on an escrow burn alone.
- **Silence favours the requester.** If nobody accepts or disputes within the review window plus the arbitration
  timeout (7 and 30 days in the tests), the COAL returns. A solver must escalate before then.
- **Slashers** can burn staked COAL. Slash only on public, objective evidence.
- `COALStaking` needs a COAL token with `burn`. A different COAL per chain means a separate deployment per chain.
- Founder vesting assumes the 24 months begin when the cliff ends and a month is 30 days. Confirm before deploy.

## Run the tests

```bash
cd contracts && npm install && forge test
```

`src/lib/protocol/contracts-parity.test.ts` (run by `npm test` at the repo root) fails if these constants drift
from `src/lib/protocol/emission.ts`.
