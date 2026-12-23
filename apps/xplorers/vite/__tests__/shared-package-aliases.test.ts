import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../..");

const importers = (scope: string): string[] => {
  const dir = join(root, "node_modules", scope);
  return readdirSync(dir, { withFileTypes: true }).flatMap((pkg) => {
    const src = join(dir, pkg.name, "src");
    try {
      return (readdirSync(src, { recursive: true }) as string[])
        .filter((f) => /\.tsx?$/.test(f) && readFileSync(join(src, f), "utf8").includes("@opennextjs/cloudflare"))
        .map((f) => `${scope}/${pkg.name}/src/${f}`);
    } catch {
      return [];
    }
  });
};

describe("shared packages that import @opennextjs/cloudflare", () => {
  it("are redirected to the app's own context in the Vite build", () => {
    const hits = [...importers("@foundry"), ...importers("@relay")];
    if (hits.length === 0) return;
    const config = readFileSync(join(root, "vite.config.mts"), "utf8");
    // Left to resolve, the real package throws on the TanStack Worker: nothing sets its context.
    expect(config, `aliased for ${hits.join(", ")}`).toMatch(/"@opennextjs\/cloudflare":\s*fileURLToPath\(new URL\("\.\/lib\/runtime\/cloudflare-context\.ts"/);
  });
});
