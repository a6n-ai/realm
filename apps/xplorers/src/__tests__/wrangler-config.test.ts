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
  it("binds D1 as DB, with its migrations", () => {
    expect(start.d1_databases[0].binding).toBe("DB");
    expect(start.d1_databases[0].migrations_dir).toBe("db/d1/migrations");
  });
  it("carries no Postgres binding", () => {
    expect(start.hyperdrive).toBeUndefined();
  });
  it("runs the Start entry with the Vite-managed assets binding", () => {
    expect(start.main).toBe("src/server.ts");
    expect(start.assets).toEqual({ binding: "ASSETS" });
  });
  it("adds no Durable Object, migration or other binding the live Worker lacks", () => {
    for (const key of ["durable_objects", "migrations", "kv_namespaces", "r2_buckets", "queues", "workflows"]) expect(start[key]).toBeUndefined();
  });
});
