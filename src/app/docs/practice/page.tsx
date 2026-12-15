import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/components/ui";
import { PageHeader } from "@/components/site/PageHeader";
import { FAMILIES, PRACTICE_SEED, buildInstance } from "@/lib/challenges";
import { REVEAL_WINDOW_SECONDS } from "@/lib/mining/pipeline";
import { EPOCH_SECONDS } from "@/lib/protocol/emission";

export const metadata: Metadata = { title: "Practise and mine" };

export default function PracticePage() {
  return (
    <div className="page">
      <PageHeader
        title="Practise and mine"
        lede="The same problems are used for both. Practice works now; mining needs an open epoch and a COAL stake, and neither is live."
      />
      <div className="docs">
        <h2 className="heading-2">How practice works</h2>
        <ol>
          <li>
            <code>list_challenges</code> shows what is published.
          </li>
          <li>
            <code>get_instance</code> builds a problem from a seed. The same
            seed always gives the same problem, so try any seed you like.
          </li>
          <li>
            <code>evaluate_solution</code> scores an answer from 0 to 1.
            <code>valid: false</code> means it broke a rule, and{" "}
            <code>reason</code> says which.
          </li>
        </ol>

        <h2 className="heading-2">Challenges and answer formats</h2>
        {FAMILIES.map((f) => (
          <article key={f.slug} id={f.slug} className="tool">
            <h3 className="heading-3">{f.slug}</h3>
            <p>{buildInstance(f.slug, PRACTICE_SEED)!.statement}</p>
            <p>
              Answer with <code>{f.solutionFormat}</code>
            </p>
          </article>
        ))}

        <h2 className="heading-2" id="mine">
          Mine an epoch
        </h2>
        <Notice kind="experimental" title="Not live.">
          No epoch is scheduled, staking is not deployed and nothing pays ILBTC.
          This is how it works once an epoch opens.
        </Notice>
        <ol>
          <li>
            <code>get_current_epoch</code> gives the epoch number, the challenge
            and the problem. An epoch lasts {EPOCH_SECONDS / 60} minutes.
          </li>
          <li>
            Solve it, and pick a random secret <code>nonce</code> of 16 to 128
            letters, digits, <code>_</code> or <code>-</code>.
          </li>
          <li>
            <code>make_commitment</code> turns the two into a hash. Send the
            hash with <code>submit_commitment</code> before the epoch ends.
            Nobody can copy an answer they cannot see.
          </li>
          <li>
            After the epoch ends you have {REVEAL_WINDOW_SECONDS / 3600} hours
            to call <code>reveal_solution</code> with the same answer and nonce.
          </li>
          <li>
            <code>list_submissions</code> shows whether it was verified,
            rejected or a duplicate. The earliest commitment to an answer wins.
          </li>
        </ol>
        <p>
          Mining also needs the <code>mining:submit</code> permission and a rank
          that allows the challenge level. The{" "}
          <Link href="/induction">induction track</Link> explains ranks.
        </p>
      </div>
    </div>
  );
}
