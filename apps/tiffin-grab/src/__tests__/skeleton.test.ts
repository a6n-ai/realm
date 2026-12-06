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
      "CAMPAIGN_WAKE", "SITE_REFRESH_WAKE", "MEAL_FILL_WAKE", "OPTIMO_POLLER", "CF_VERSION_METADATA",
    ];
    const all = [...names(next), ...next.durable_objects.bindings.map((b: { name: string }) => b.name)];
    expect(all.filter((b) => !waiting.includes(b) && !names(start).includes(b))).toEqual([]);
  });

  // The cutover deploys this build as `tiffin-grab`, over the live Worker: whatever the account holds for that name must stay.
  it("has a cutover config that differs from the Next Worker's only in how it is built", () => {
    const cutover = jsonc("wrangler.cutover.jsonc");
    const build = ["$schema", "main", "no_bundle", "build", "rules", "define", "assets", "upload_source_maps"];
    const rest = (config: Record<string, unknown>) => Object.fromEntries(Object.entries(config).filter(([k]) => !build.includes(k)));
    expect(rest(cutover)).toEqual(rest(next));
    expect(cutover.main).toBe("src/server.ts");
    expect(cutover.assets).toEqual({ binding: "ASSETS" });
    expect(cutover.migrations).toEqual([{ tag: "v1", new_sqlite_classes: ["OptimoPoller"] }, { tag: "v2", new_sqlite_classes: ["DOQueueHandler"] }]);
  });

  it("exports every class the cutover config names, from the TanStack entry", () => {
    const { durable_objects, workflows } = jsonc("wrangler.cutover.jsonc");
    const entry = readFileSync("src/server.ts", "utf8");
    const exported = [...durable_objects.bindings.map((b: { class_name: string }) => b.class_name), ...workflows.map((w: { class_name: string }) => w.class_name), "RelayAudience"];
    expect(exported.filter((name) => !new RegExp(`\\b${name}\\b`).test(readFileSync("cloudflare/app-worker.js", "utf8") + readFileSync("cloudflare/do-queue-stub.js", "utf8"))).sort()).toEqual([]);
    expect(entry).toContain("cloudflare/app-worker.js");
    expect(entry).toContain("cloudflare/do-queue-stub.js");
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
