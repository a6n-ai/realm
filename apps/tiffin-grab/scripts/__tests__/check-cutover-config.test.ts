import { describe, expect, it } from "vitest";
import { findDrift, findUnported, parseJsonc } from "../check-cutover-config.mjs";

const source = {
  main: "src/server.ts",
  assets: { binding: "ASSETS" },
  routes: [{ pattern: "tiffingrab.ca", custom_domain: true }],
  triggers: { crons: [] },
  migrations: [{ tag: "v1", new_sqlite_classes: ["OptimoPoller"] }],
  d1_databases: [{ binding: "NEXT_TAG_CACHE_D1", database_id: "x" }],
};
const written = { ...source, main: "index.mjs", assets: { binding: "ASSETS", directory: "../client" }, d1_databases: [{ binding: "NEXT_TAG_CACHE_D1", database_id: "x", migrations_dir: "m" }], dev: {} };

describe("check-cutover-config", () => {
  it("accepts what the plugin writes", () => expect(findDrift(source, written)).toEqual([]));

  it.each(["routes", "triggers", "migrations"])("names %s when the build drops it", (key) => {
    const { [key]: _gone, ...without } = written as Record<string, unknown>;
    expect(findDrift(source, without).join()).toContain(`${key}:`);
  });

  it("sees a changed cron list", () => expect(findDrift(source, { ...written, triggers: { crons: ["* * * * *"] } })).toHaveLength(1));

  it("lists every route still without a TanStack twin", () => {
    expect(findUnported([])).toEqual([]);
    expect(findUnported(["app/api/webhooks/stripe/route.ts"])).toHaveLength(1);
  });

  it("reads comments and trailing commas but not a // inside a string", () => {
    expect(parseJsonc('{ "a": "http://x", // note\n "b": [1,], }')).toEqual({ a: "http://x", b: [1] });
  });
});
