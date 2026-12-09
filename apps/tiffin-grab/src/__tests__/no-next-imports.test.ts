import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOTS = ["app", "lib", "components", "src", "e2e", "scripts", "skeleton-audit", "db", "cloudflare"];
// next/og stays: vite/og-workerd.ts patches Next's edge build of it, and nothing else in lib/web replaces ImageResponse.
// The two tests load tools that ship inside the next package (a parser, the dev action-log formatter).
const ALLOWED = ["app/api/refer-card/[code]/route.tsx", "components/__tests__/no-native-title-hints.test.ts", "lib/google/__tests__/upload.test.ts"];
const NEXT_SPEC = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*|\)\(\s*|\b(?:vi|jest)\.\w+\(\s*)["'`]next(?:\/[\w/.-]+)?["'`]/g;

// App code imports @/lib/web/*; the next/* aliases in vite/next-aliases.ts exist only for shared packages.
describe("app code and Next", () => {
  it("does not import next or next/*", () => {
    const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", ...ROOTS], { encoding: "utf8" })
      .split("\n")
      .filter((f) => /\.(?:[cm]?[jt]sx?)$/.test(f) && !f.startsWith("lib/web/") && !f.endsWith("no-next-imports.test.ts") && !ALLOWED.includes(f));
    const hits = files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(NEXT_SPEC)].map((m) => `${f}: ${m[0]}`));
    expect(hits).toEqual([]);
  });
});
