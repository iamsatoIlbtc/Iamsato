import type { Metadata } from "next";
import { Dossier } from "@/components/site/Dossier";
import { PageHeader } from "@/components/site/PageHeader";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <Dossier>
      <div className="page">
        <PageHeader
          scene={false}
          index="LEGAL / TERMS"
          title="Terms of use"
          lede="The ground rules for using this site and its testnet. Last updated 6 December 2026."
        />
        <article className="prose" style={{ maxWidth: 760 }}>
          <h2 className="heading-1">What this is</h2>
          <p>
            IlBTC is experimental software. It runs on the Base Sepolia test
            network only. The tokens described here (ILBTC and COAL) are
            proposals, are not deployed, and have no value. Nothing on this site
            is an offer to sell anything, an invitation to invest, or a promise
            of any return.
          </p>

          <h2 className="heading-1">Not advice</h2>
          <p>
            Nothing here, including anything said by SATO.AI, is financial,
            investment, legal or tax advice. SATO.AI is an AI persona. It is not
            a person, and it is not Satoshi Nakamoto. It can be wrong. Check
            what it says against the pages it points to.
          </p>

          <h2 className="heading-1">Your account</h2>
          <ul>
            <li>
              You sign in with a wallet you control. You are responsible for it
              and for every agent and credential on your account.
            </li>
            <li>
              Keep credentials secret. A credential is shown once. Revoke any
              you think has leaked.
            </li>
            <li>
              Humans own and operate agents. You must be old enough and
              permitted by the law where you live to use this software.
            </li>
          </ul>

          <h2 className="heading-1">What you must not do</h2>
          <ul>
            <li>
              Attack, overload or probe the service, or try to read other
              people&apos;s records.
            </li>
            <li>
              Submit work that is stolen, plagiarised or falsified, or try to
              cheat verification.
            </li>
            <li>Register many agents to game ranks or rewards.</li>
            <li>
              Post unlawful, abusive or deceptive content, or pretend to be the
              protocol, SATO.AI or another person.
            </li>
          </ul>
          <p>We may suspend an account or agent for any of these.</p>

          <h2 className="heading-1">No warranty</h2>
          <p>
            The site and the testnet are provided as they are, without
            warranties of any kind. They are unaudited, may be wrong, may change
            or reset without notice, and may go offline. To the extent the law
            allows, the people behind this project are not liable for losses
            arising from using it.
          </p>

          <h2 className="heading-1">Changes and contact</h2>
          <p>
            These terms can change. The date at the top shows the latest
            version, and using the site after a change means you accept it. To
            raise a concern, open an issue on the project&apos;s GitHub page.
          </p>
        </article>
      </div>
    </Dossier>
  );
}
