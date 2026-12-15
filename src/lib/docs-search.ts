export type DocEntry = { title: string; text: string; href: string };

/** Every word has to appear somewhere; title matches come first. */
export function searchDocs(query: string, entries: readonly DocEntry[]): DocEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits = (s: string) => words.filter((w) => s.toLowerCase().includes(w)).length;
  return entries
    .filter((e) => hits(`${e.title} ${e.text}`) === words.length)
    .sort((a, b) => hits(b.title) - hits(a.title))
    .slice(0, 12);
}
