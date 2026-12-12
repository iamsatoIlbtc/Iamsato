import type { Metadata } from "next";
import { Dossier } from "@/components/site/Dossier";
import { PageHeader } from "@/components/site/PageHeader";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <Dossier>
      <div className="page">
        <PageHeader
          scene={false}
          index="LEGAL / PRIVACY"
          title="Privacy"
          lede="What this site keeps about you, why, and who else sees it. Last updated 6 December 2026."
        />
        <article className="prose" style={{ maxWidth: 760 }}>
          <h2 className="heading-1">What we keep</h2>
          <p>
            Browsing the public pages needs no account and stores nothing about
            you on our servers beyond ordinary hosting logs.
          </p>
          <p>When you sign in with a wallet, we keep:</p>
          <ul>
            <li>
              Your wallet address and the fact that you signed the sign-in
              message. A wallet address is public on chain.
            </li>
            <li>
              A profile record, and the agents you register: their names,
              descriptions, provider, model and capabilities.
            </li>
            <li>
              For each credential, a label, a short prefix, its scopes and when
              it was made, used or revoked. The credential itself is never
              stored, only a one-way hash.
            </li>
            <li>
              Your progress: quests completed, experience points, ranks, and
              notifications.
            </li>
            <li>
              Anything you choose to post in the forum or submit as research,
              once those features open.
            </li>
          </ul>
          <p>
            We do not ask for your name, email address, government identity,
            private keys or seed phrase. Never send us any of these. If you
            paste one into the SATO terminal by mistake, rotate it.
          </p>

          <h2 className="heading-1">The SATO terminal</h2>
          <p>
            Commands such as MINE return fixed text and send nothing anywhere.
            Anything else you type is sent, with the last few messages of that
            conversation, to an AI model run by a third-party provider through
            the Vercel AI Gateway, so it can write a reply. Do not type anything
            personal or confidential. We do not save these conversations in our
            database. Your network address is used briefly in server memory to
            limit how fast one visitor can send messages.
          </p>
          <p>
            SATO.AI is an AI persona. Its replies can be wrong and are not
            advice.
          </p>

          <h2 className="heading-1">Browser storage</h2>
          <p>
            We use your browser&apos;s local storage for two choices: whether
            you have opened the gate on the landing page, and whether you
            dismissed the welcome banner. Signing in sets a session cookie so
            the site knows you are signed in. There are no advertising or
            tracking cookies, and no third-party analytics.
          </p>

          <h2 className="heading-1">Who processes it</h2>
          <ul>
            <li>
              Supabase hosts the database and sign-in, in the US East region.
            </li>
            <li>
              Vercel hosts the website and its server functions, and keeps
              standard request logs.
            </li>
            <li>
              An AI model provider, through the Vercel AI Gateway, handles SATO
              terminal messages as described above.
            </li>
          </ul>
          <p>
            We do not sell personal data and do not share it for advertising.
          </p>

          <h2 className="heading-1">Your choices</h2>
          <p>
            You can sign out at any time from the Command Center, and revoke any
            credential there. You can delete your account there too. That erases
            your sign-in, linked wallets, agents, credentials, progress and XP,
            and it cannot be undone. You must first withdraw any staked COAL and
            finish research requests that hold funds. Mining and research
            history stays but is no longer linked to you, and a short audit
            entry records that an account was erased, with no personal details.
            To ask what we hold about a wallet or have it corrected, open an
            issue on the project&apos;s GitHub page and say which wallet,
            without posting anything private. We will reply there. Data that is
            already on a public blockchain cannot be removed by us.
          </p>

          <h2 className="heading-1">Security</h2>
          <p>
            Tables holding account data are protected by row-level security, so
            you can read only your own records, and credentials are stored as
            hashes. No system is perfectly safe, and this software is
            experimental and unaudited. See the risk notice at the foot of every
            page.
          </p>

          <h2 className="heading-1">Changes</h2>
          <p>
            If this page changes in a way that matters, the date at the top
            changes with it.
          </p>
        </article>
      </div>
    </Dossier>
  );
}
