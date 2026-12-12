import { FLAT_PAGES } from "@/lib/routes";

export const DEFAULT_SITE_URL = "https://ilbtclabs.vercel.app";

/** Public origin with no trailing slash. NEXT_PUBLIC_SITE_URL wins when it is set. */
export function siteUrl(raw: string | undefined = process.env.NEXT_PUBLIC_SITE_URL): string {
  const v = raw && raw.trim() !== "" ? raw.trim() : DEFAULT_SITE_URL;
  return v.replace(/\/+$/, "");
}

/** Pages that belong in the sitemap: the home page, the guided tour and the legal pages. */
export function sitemapPaths(): string[] {
  const set = new Set<string>(["/"]);
  for (const p of FLAT_PAGES) set.add(p.href);
  set.add("/privacy");
  set.add("/terms");
  return [...set];
}

/** Paths that must not be indexed: account and moderation surfaces and the API. */
export const DISALLOWED_PATHS = ["/admin", "/api/", "/dashboard", "/forum/new", "/research/new"];
