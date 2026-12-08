/**
 * Compares what search engines and link previews see on a page served by two builds.
 *
 *   node scripts/seo-diff.ts <baseA> <baseB> <paths.json>     (paths.json: ["/", "/menu", ...])
 */
export type Seo = {
  status: number;
  title: string | null;
  description: string | null;
  canonical: string | null;
  robots: string | null;
  ogTitle: string | null;
  ogImage: string | null;
  jsonLd: string[];
  h1: string[];
  headers: Record<string, string>;
};

const HEADERS = ["cache-control", "x-robots-tag", "content-type", "location"];
// &amp; last, or "&amp;lt;" is decoded twice.
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
// Repeats until nothing changes, so a tag split by another tag goes too. Code scanning only follows the loop form.
const stripTags = (s: string) => {
  let out = s;
  let before: string;
  do {
    before = out;
    out = out.replace(/<[^>]*>/g, "");
  } while (out !== before);
  return out;
};
const strip = (s: string) => decode(stripTags(s).replace(/\s+/g, " ").trim());

function attr(tag: string, name: string) {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? decode(m[2] ?? m[3] ?? "") : null;
}

function metaContent(html: string, key: "name" | "property", value: string) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) if (attr(tag, key)?.toLowerCase() === value) return attr(tag, "content");
  return null;
}

const sortKeys = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sortKeys(x)])) : v;

export function extractSeo(html: string, headers: Headers, status: number): Seo {
  const canonicalTag = (html.match(/<link\b[^>]*>/gi) ?? []).find((t) => attr(t, "rel")?.toLowerCase() === "canonical");
  const jsonLd = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => {
    try {
      return JSON.stringify(sortKeys(JSON.parse(m[1]!)));
    } catch {
      return m[1]!.trim();
    }
  });
  return {
    status,
    title: /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ? strip(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)![1]!) : null,
    description: metaContent(html, "name", "description"),
    canonical: canonicalTag ? attr(canonicalTag, "href") : null,
    robots: metaContent(html, "name", "robots"),
    ogTitle: metaContent(html, "property", "og:title"),
    ogImage: metaContent(html, "property", "og:image"),
    jsonLd,
    h1: [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => strip(m[1]!)),
    headers: Object.fromEntries(HEADERS.flatMap((h) => (headers.get(h) ? [[h, headers.get(h)!]] : []))),
  };
}

export type SeoDiff = { path: string; a: unknown; b: unknown };

export function diffSeo(a: Seo, b: Seo): SeoDiff[] {
  const out: SeoDiff[] = [];
  for (const key of ["status", "title", "description", "canonical", "robots", "ogTitle", "ogImage", "jsonLd", "h1"] as const) {
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) out.push({ path: key, a: a[key], b: b[key] });
  }
  for (const h of HEADERS) if (a.headers[h] !== b.headers[h]) out.push({ path: `headers.${h}`, a: a.headers[h], b: b.headers[h] });
  return out;
}

async function fetchSeo(base: string, path: string) {
  const res = await fetch(new URL(path, base), { redirect: "manual", headers: { accept: "text/html" } });
  return extractSeo(res.status < 300 || res.status >= 400 ? await res.text() : "", res.headers, res.status);
}

async function main() {
  const [baseA, baseB, pathsFile] = process.argv.slice(2);
  if (!baseA || !baseB || !pathsFile) throw new Error("usage: seo-diff.ts <baseA> <baseB> <paths.json>");
  const paths: string[] = JSON.parse((await import("node:fs")).readFileSync(pathsFile, "utf8"));
  let differing = 0;
  for (const path of paths) {
    const diffs = diffSeo(await fetchSeo(baseA, path), await fetchSeo(baseB, path));
    if (diffs.length) differing++;
    for (const d of diffs) console.log(`${path}  ${d.path}\n  A: ${JSON.stringify(d.a)}\n  B: ${JSON.stringify(d.b)}`);
  }
  console.log(`${paths.length} pages compared, ${differing} differ`);
  process.exit(differing ? 1 : 0);
}

if (process.argv[1]?.endsWith("seo-diff.ts")) main().catch((e) => { console.error(e); process.exit(2); });
