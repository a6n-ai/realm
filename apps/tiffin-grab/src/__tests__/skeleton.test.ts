import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// wrangler config files are JSONC: drop comments (not inside strings) and trailing commas.
function jsonc(path: string) {
  const text = readFileSync(path, "utf8")
    .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (_m, str) => str ?? "")
    .replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(text);
}

describe("TanStack skeleton config", () => {
  const next = jsonc("wrangler.jsonc");
  const start = jsonc("wrangler.start.jsonc");

  it("is a separate Worker with no public route", () => {
    expect(start.name).toBe("tiffin-grab-start");
    expect(start.routes).toBeUndefined();
    expect(start.workers_dev).toBe(false);
  });

  it("binds the same database and cache as the Next Worker", () => {
    expect(start.hyperdrive[0].id).toBe(next.hyperdrive[0].id);
    expect(start.kv_namespaces[0].id).toBe(next.kv_namespaces[0].id);
    expect(start.compatibility_flags).toEqual(next.compatibility_flags);
  });

  it("transforms images as the Next Worker does: an upload thumbnail is blurred before it is stored", () => {
    expect(start.images).toEqual(next.images);
  });

  // A missing binding only fails on Workers (the code passes through elsewhere), so no other test notices.
  it("has every binding of the Next Worker, except the ones that wait for the cutover", () => {
    const names = (config: unknown): string[] =>
      !config || typeof config !== "object" ? [] : Object.entries(config).flatMap(([k, v]) => (k === "binding" && typeof v === "string" ? [v] : names(v)));
    const waiting = [
      // Next only.
      "NEXT_INC_CACHE_R2_BUCKET", "NEXT_TAG_CACHE_D1", "NEXT_CACHE_DO_QUEUE",
      // Stay on `tiffin-grab` until the final infra phase.
      "CAMPAIGN_WAKE", "SITE_REFRESH_WAKE", "OPTIMO_POLLER", "CF_VERSION_METADATA",
    ];
    const all = [...names(next), ...next.durable_objects.bindings.map((b: { name: string }) => b.name)];
    expect(all.filter((b) => !waiting.includes(b) && !names(start).includes(b))).toEqual([]);
  });

  it("keeps the Next deploy and preview on wrangler.jsonc: the Vite build writes .wrangler/deploy/config.json, which would otherwise redirect them to the TanStack Worker", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(scripts["cf:preview"]).toContain("--config wrangler.jsonc");
    expect(scripts["cf:deploy"]).toContain("--config wrangler.jsonc");
  });

  it("defines the three scripts", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(scripts["start:dev"]).toContain("vite dev");
    // The build leaves no .wrangler/deploy/config.json behind, so a bare wrangler command keeps meaning the Next Worker.
    expect(scripts["start:build"]).toBe("vite build && node scripts/check-client-bundle.mjs dist/client && rm -f .wrangler/deploy/config.json");
    expect(scripts["start:preview"]).toContain("wrangler dev -c dist/server/wrangler.json");
  });
});
