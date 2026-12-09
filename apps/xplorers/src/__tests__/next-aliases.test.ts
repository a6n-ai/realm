import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nextAliases } from "../../vite/next-aliases";

// An unaliased next/* import pulls Next's own server code into the Worker, where it fails only when that path runs.
const SPECIFIER = /(?:^import (?!type\b)[^;]*?from|^export [^;]*?from|\bimport\()\s*["'](next(?:\/[\w/.-]+)?)["']/gm;

function specifiers(source: string): string[] {
  return [...source.matchAll(SPECIFIER)].map((m) => m[1]!);
}

function packageFiles(scope: string): string[] {
  const dir = join("node_modules", scope);
  return readdirSync(dir).flatMap((pkg) => {
    try {
      return (readdirSync(join(dir, pkg, "src"), { recursive: true, encoding: "utf8" }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => join(dir, pkg, "src", f));
    } catch {
      return [];
    }
  });
}

describe("next/* imports", () => {
  const aliases = nextAliases(new URL("../../", import.meta.url));

  it("each one in the app and in shared packages has an alias, bare and with .js", () => {
    const appFiles = execFileSync("git", ["ls-files", "app", "components", "lib", "db", "src", "proxy.ts"], { encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f));
    const missing = new Set<string>();
    for (const f of [...appFiles, ...packageFiles("@foundry"), ...packageFiles("@relay")]) {
      for (const name of specifiers(readFileSync(f, "utf8"))) {
        for (const spelling of [name, `${name}.js`]) if (!aliases[spelling]) missing.add(`${spelling} (${f})`);
      }
    }
    expect([...missing]).toEqual([]);
  });

  // better-auth's nextCookies imports "next/headers.js": past the shim, every cookie it set was silently dropped.
  it("gives a dependency's .js spelling the same shim", () => {
    for (const [name, file] of Object.entries(aliases)) if (name.startsWith("next/") && !name.endsWith(".js")) expect(aliases[`${name}.js`], name).toBe(file);
    expect(aliases["next/headers.js"]).toContain("lib/web/headers");
    expect(readFileSync("vite.config.mts", "utf8")).toContain("...nextAliases(");
  });
});
