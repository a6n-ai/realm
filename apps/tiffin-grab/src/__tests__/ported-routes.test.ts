import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const files = execFileSync("git", ["ls-files", "app"], { encoding: "utf8" }).split("\n");

/** Every address Next answers from a file of its own rather than from a page. */
const handlers = files.filter((f) => /\/route\.tsx?$/.test(f) || f === "app/sitemap.ts");

const served = new Set(
  (readdirSync("src", { recursive: true, encoding: "utf8" }) as string[])
    .filter((f) => /\.tsx?$/.test(f) && !f.startsWith("__tests__"))
    .flatMap((f) => [...readFileSync(`src/${f}`, "utf8").matchAll(/from "@\/(app\/(?:[^"]+\/route|sitemap))"/g)].map((m) => m[1]!)),
);

describe("Next handlers on the TanStack Worker", () => {
  // Without this a handler nobody wrote a route for simply stops answering at cutover.
  it("are each served, or listed in unported-routes.json until they are", () => {
    const unported = handlers.filter((f) => !served.has(f.replace(/\.tsx?$/, ""))).sort();
    expect(handlers.length).toBeGreaterThan(80);
    expect(unported).toEqual(JSON.parse(readFileSync("src/__tests__/unported-routes.json", "utf8")));
  });

  it("keep the icons and share cards Next serves from app/", () => {
    const metadata = files.filter((f) => /\/(favicon|icon|apple-icon|opengraph-image|twitter-image|manifest|robots)\.(ico|svg|png|jpe?g|json|webmanifest|ts|tsx|txt)$/.test(f) && !f.endsWith(".alt.txt"));
    const emitted = readFileSync("vite/static-images.ts", "utf8");
    expect(metadata.length).toBeGreaterThan(0);
    expect(metadata.filter((f) => !(emitted.includes(`"${f.slice(4)}"`) || existsSync(`public/${f.slice(4)}`)))).toEqual([]);
  });
});
