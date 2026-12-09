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
  const production = jsonc("wrangler.production.jsonc");
  const start = jsonc("wrangler.start.jsonc");

  it("is a separate Worker with no public route", () => {
    expect(start.name).toBe("tiffin-grab-start");
    expect(start.routes).toBeUndefined();
    expect(start.workers_dev).toBe(false);
  });

  it("binds the same database and cache as the production Worker", () => {
    expect(start.hyperdrive[0].id).toBe(production.hyperdrive[0].id);
    expect(start.kv_namespaces[0].id).toBe(production.kv_namespaces[0].id);
    expect(start.compatibility_flags).toEqual(production.compatibility_flags);
  });

  it("transforms images as the production Worker does: an upload thumbnail is blurred before it is stored", () => {
    expect(start.images).toEqual(production.images);
  });

  // A missing binding only fails on Workers (the code passes through elsewhere), so no other test notices.
  it("has every binding of the production Worker, except the production-only ones", () => {
    const names = (config: unknown): string[] =>
      !config || typeof config !== "object" ? [] : Object.entries(config).flatMap(([k, v]) => (k === "binding" && typeof v === "string" ? [v] : names(v)));
    const waiting = [
      // Production only.
      "NEXT_INC_CACHE_R2_BUCKET", "NEXT_TAG_CACHE_D1", "NEXT_CACHE_DO_QUEUE",
      "CAMPAIGN_WAKE", "SITE_REFRESH_WAKE", "MEAL_FILL_WAKE", "OPTIMO_POLLER", "CF_VERSION_METADATA",
    ];
    const all = [...names(production), ...production.durable_objects.bindings.map((b: { name: string }) => b.name)];
    expect(all.filter((b) => !waiting.includes(b) && !names(start).includes(b))).toEqual([]);
  });

  it("builds the production Worker from the TanStack entry and keeps its Durable Object migrations", () => {
    expect(production.main).toBe("src/server.ts");
    expect(production.assets).toEqual({ binding: "ASSETS" });
    expect(production.migrations).toEqual([{ tag: "v1", new_sqlite_classes: ["OptimoPoller"] }, { tag: "v2", new_sqlite_classes: ["DOQueueHandler"] }]);
  });

  it("exports every class the production config names, from the TanStack entry", () => {
    const { durable_objects, workflows } = jsonc("wrangler.production.jsonc");
    const entry = readFileSync("src/server.ts", "utf8");
    const exported = [...durable_objects.bindings.map((b: { class_name: string }) => b.class_name), ...workflows.map((w: { class_name: string }) => w.class_name), "RelayAudience"];
    expect(exported.filter((name) => !new RegExp(`\\b${name}\\b`).test(readFileSync("cloudflare/app-worker.js", "utf8") + readFileSync("cloudflare/do-queue-stub.js", "utf8"))).sort()).toEqual([]);
    expect(entry).toContain("cloudflare/app-worker.js");
    expect(entry).toContain("cloudflare/do-queue-stub.js");
  });

  it("defines the three scripts", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(scripts["start:dev"]).toContain("vite dev");
    // The build leaves no .wrangler/deploy/config.json behind, so a bare wrangler command does not follow it to the built config.
    expect(scripts["start:build"]).toBe("vite build && node scripts/check-client-bundle.mjs dist/client && rm -f .wrangler/deploy/config.json");
    expect(scripts["start:preview"]).toContain("wrangler dev -c dist/server/wrangler.json");
  });
});
