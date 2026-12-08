import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { ENTRY_BUDGET, findOverweight, findServerCode } from "../check-client-bundle.mjs";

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

// Random text barely compresses, so its size on the wire is about what is written.
const noise = (kb: number) => `const x="${randomBytes(kb * 1024).toString("base64").slice(0, kb * 1024)}"`;

describe("first-load weight budget", () => {
  const entry = 'import{a as b}from"./a.js";import"./c.js";export{d}from"./d.js";const lazy=()=>import("./lazy.js");';
  const files = (kb: number) => ({ "entry-x1.js": entry, "a.js": 'import e from"./c.js";' + noise(kb), "c.js": "export default 1", "d.js": "export const d=1", "lazy.js": noise(900) });

  it("passes an entry within the budget, leaving lazy files out", () => {
    expect(findOverweight(bundle(files(20)), 60 * 1024)).toBeNull();
  });
  it("fails when a file the entry imports grows past it", () => {
    expect(findOverweight(bundle(files(120)), 60 * 1024)).toMatch(/entry and what it imports: \d+ KB gzipped, budget 60 KB/);
  });
  it("has a budget near today's entry", () => {
    expect(ENTRY_BUDGET).toBeLessThanOrEqual(400 * 1024);
  });
  it.each([
    ["no entry", { "a.js": "1" }],
    ["two entries", { "entry-a.js": "1", "entry-b.js": "2" }],
  ])("fails rather than measures nothing with %s", (_what, set) => {
    expect(findOverweight(bundle(set), 60 * 1024)).toMatch(/expected one assets\/entry-/);
  });
});
