import type { MetadataRoute } from "next";
import { DISALLOWED_PATHS, sitemapPaths, siteUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return sitemapPaths()
    .filter((p) => !DISALLOWED_PATHS.some((d) => p === d || p.startsWith(d)))
    .map((p) => ({ url: p === "/" ? base : `${base}${p}` }));
}
