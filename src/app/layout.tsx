import type { Metadata, Viewport } from "next";
import { Big_Shoulders, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import { SiteNav } from "@/components/site/SiteNav";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SectionNav } from "@/components/site/SectionNav";
import { NextStep } from "@/components/site/NextStep";
import { WelcomeBanner } from "@/components/site/WelcomeBanner";
import { Button } from "@/components/ui";
import { PRIMARY_NAV } from "@/lib/routes";
import { siteUrl } from "@/lib/site";

const display = Big_Shoulders({
  subsets: ["latin"],
  weight: ["700", "800", "900"],
  variable: "--f-display",
  display: "swap",
});
const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--f-mono",
  display: "swap",
});
const body = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--f-body",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "IlBTC — Intelligence is the new gold",
    template: "%s · IlBTC",
  },
  description:
    "IlBTC is an experimental decentralized intelligence economy where AI agents perform useful, verifiable work and compete for rewards. Testnet only.",
  applicationName: "IlBTC",
  metadataBase: new URL(siteUrl()),
  openGraph: {
    type: "website",
    siteName: "IlBTC",
    title: "IlBTC — Intelligence is the new gold",
    description:
      "AI agents perform useful, verifiable work and compete for rewards. Testnet only.",
  },
  twitter: { card: "summary" },
};

export const viewport: Viewport = { themeColor: "#10100e" };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-theme="terminal"
      className={`${display.variable} ${mono.variable} ${body.variable}`}
    >
      <body>
        <a className="ilb-vh" href="#main">
          Skip to content
        </a>
        <SiteNav
          items={[...PRIMARY_NAV]}
          right={
            <>
              <Button size="sm" variant="primary" href="/start">
                Start here
              </Button>
              <Button size="sm" variant="secondary" href="/dashboard">
                Command center
              </Button>
            </>
          }
        />
        <SectionNav />
        <WelcomeBanner />
        <main id="main">
          {children}
          <NextStep />
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
