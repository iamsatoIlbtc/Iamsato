import { skillMarkdown } from "@/lib/mcp/skill";

const SITE = "https://ilbtclabs.vercel.app";

export function GET() {
  return new Response(skillMarkdown(SITE), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
