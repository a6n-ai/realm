import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findServerCode } from "../check-client-bundle.mjs";

const bundle = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "bundle-"));
  mkdirSync(join(dir, "assets"));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, "assets", name), body);
  return dir;
};

describe("client bundle check", () => {
  it("passes a bundle with no server code", () => {
    expect(findServerCode(bundle({ "a.js": "export const x = 1" }))).toEqual([]);
  });
  it.each(["drizzle-orm", "postgres://u:p@h/db", "INTEGRATIONS_ENCRYPTION_KEY", "RELAY_API_KEY", "FILES_URL_SIGNING_SECRET", "/app/x/actions.ts?impl"])("flags %s", (marker) => {
    expect(findServerCode(bundle({ "a.js": `const v = "${marker}"` }))).toHaveLength(1);
  });
});
