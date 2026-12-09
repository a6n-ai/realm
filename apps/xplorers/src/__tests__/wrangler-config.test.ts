import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const parseJsonc = (file: string) =>
  JSON.parse(
    readFileSync(join(__dirname, "../..", file), "utf8")
      .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (_m, str) => str ?? "")
      .replace(/,(\s*[}\]])/g, "$1"),
  );

const next = parseJsonc("wrangler.jsonc");
const start = parseJsonc("wrangler.production.jsonc");

describe("wrangler.production.jsonc", () => {
  it.each(["name", "routes", "compatibility_date", "compatibility_flags", "placement", "vars", "workers_dev", "preview_urls"])("keeps %s from wrangler.jsonc", (key) => {
    expect(start[key]).toEqual(next[key]);
  });
  it("binds the same Hyperdrive", () => {
    expect(start.hyperdrive[0].id).toBe(next.hyperdrive[0].id);
    expect(start.hyperdrive[0].binding).toBe("HYPERDRIVE");
  });
  it("keeps the self reference, observability and cron reset", () => {
    expect(start.services).toEqual(next.services);
    expect(start.observability).toEqual(next.observability);
    expect(start.triggers).toEqual(next.triggers);
  });
  it("runs the Start entry with the Vite-managed assets binding", () => {
    expect(start.main).toBe("src/server.ts");
    expect(start.assets).toEqual({ binding: "ASSETS" });
  });
  it("adds no Durable Object, migration or other binding the live Worker lacks", () => {
    for (const key of ["durable_objects", "migrations", "kv_namespaces", "r2_buckets", "d1_databases", "queues", "workflows"]) expect(start[key]).toBeUndefined();
  });
});
