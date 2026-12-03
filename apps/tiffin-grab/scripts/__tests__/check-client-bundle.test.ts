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
  it.each([
    'import"drizzle-orm"',
    'const u="postgres://u:p@h/db"',
    "const k=process.env.INTEGRATIONS_ENCRYPTION_KEY",
    "const k=env.RELAY_API_KEY",
    'const k=read("FILES_URL_SIGNING_SECRET")',
    "const k=e[`INTEGRATIONS_ENCRYPTION_KEY`]",
    'import("/app/x/actions.ts?impl")',
  ])("flags %s", (code) => {
    expect(findServerCode(bundle({ "a.js": code }))).toHaveLength(1);
  });
  it("leaves page copy that only names a setting for the admin to set", () => {
    expect(findServerCode(bundle({ "a.js": 'const t="Set INTEGRATIONS_ENCRYPTION_KEY on the server to store the API secret."' }))).toEqual([]);
  });
});
