import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const parseJsonc = (file: string) =>
  JSON.parse(
    readFileSync(join(__dirname, "../..", file), "utf8")
      .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (_m, str) => str ?? "")
      .replace(/,(\s*[}\]])/g, "$1"),
  );

const start = parseJsonc("wrangler.production.jsonc");

describe("wrangler.production.jsonc", () => {
  it("is the xplorers Worker", () => {
    expect(start.name).toBe("xplorers");
  });
  it("binds Hyperdrive as HYPERDRIVE", () => {
    expect(start.hyperdrive[0].binding).toBe("HYPERDRIVE");
    expect(start.hyperdrive[0].id).toBeTruthy();
  });
  it("runs the Start entry with the Vite-managed assets binding", () => {
    expect(start.main).toBe("src/server.ts");
    expect(start.assets).toEqual({ binding: "ASSETS" });
  });
  it("adds no Durable Object, migration or other binding the live Worker lacks", () => {
    for (const key of ["durable_objects", "migrations", "kv_namespaces", "r2_buckets", "d1_databases", "queues", "workflows"]) expect(start[key]).toBeUndefined();
  });
});
