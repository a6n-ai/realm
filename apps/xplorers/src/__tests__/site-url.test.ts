import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIST = join(__dirname, "../../dist");
const built = existsSync(join(DIST, "client/assets"));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// task 15 runs it after `NEXT_PUBLIC_SITE_URL=https://xplorers.a6n.ai pnpm start:build`.
describe.skipIf(!built)("built site url", () => {
  const files = built
    ? [...walk(join(DIST, "client/assets")).filter((f) => f.endsWith(".js")), ...walk(join(DIST, "server")).filter((f) => /\.(m?js)$/.test(f))]
    : [];
  const text = files.map((f) => readFileSync(f, "utf8")).join("\n");

  it("bakes in the configured origin", () => {
    expect(text).toContain("https://xplorers.a6n.ai");
  });

  it("keeps no xplorers.life canonical", () => {
    expect(text).not.toMatch(/https:\/\/xplorers\.life/);
  });
});
