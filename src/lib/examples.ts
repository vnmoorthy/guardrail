import { promises as fs } from "fs";
import path from "path";

export type Example = {
  id: string;
  title: string;
  intent: string;
  expected: string | null;
  sourceUrl: string | null;
  fetchedAt: string | null;
  text: string;
};

/**
 * Saved page snapshots in examples/ (real pages, header lines start with #):
 *   # Title: …   # Source: <url>   # Fetched: <ISO time>   # Intent: "…"   # Expected: …
 */
export async function loadExamples(): Promise<Example[]> {
  const dir = path.join(process.cwd(), "examples");
  let files: string[] = [];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith(".txt")).sort();
  } catch {
    return [];
  }
  return Promise.all(
    files.map(async (file) => {
      const raw = await fs.readFile(path.join(dir, file), "utf8");
      const header = raw.split("\n").filter((l) => l.startsWith("#"));
      const text = raw
        .split("\n")
        .filter((l) => !l.startsWith("#"))
        .join("\n")
        .trim();
      const field = (name: string) =>
        header
          .map((l) => l.match(new RegExp(`^#\\s*${name}[^:]*:\\s*(.+)$`, "i"))?.[1]?.trim())
          .find(Boolean) ?? null;
      const id = file.replace(/\.txt$/, "");
      const fallbackTitle = id
        .replace(/^\d+-/, "")
        .split("-")
        .map((w) => w[0].toUpperCase() + w.slice(1))
        .join(" ");
      return {
        id,
        title: field("Title") ?? fallbackTitle,
        intent: (field("Intent") ?? "").replace(/^"|"$/g, ""),
        expected: field("Expected")?.split(/[\s(—-]/)[0] ?? null,
        sourceUrl: field("Source")?.match(/https?:\/\/\S+/)?.[0] ?? null,
        fetchedAt: field("Fetched"),
        text,
      };
    })
  );
}
