import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { assertPreviewReady } from "../preview-guard";

let root: string;
const devVars = () => writeFileSync(join(root, ".dev.vars"), "BETTER_AUTH_URL=http://localhost:8787\n");
const build = (production: Record<string, string>) => {
  mkdirSync(join(root, ".open-next/cloudflare"), { recursive: true });
  writeFileSync(
    join(root, ".open-next/cloudflare/next-env.mjs"),
    `export const production = ${JSON.stringify(production)};\nexport const development = {};\nexport const test = {};\n`,
  );
};

describe("assertPreviewReady", () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "preview-guard-"));
  });

  it("passes with .dev.vars and a build that embeds no .env values", () => {
    devVars();
    build({});
    expect(() => assertPreviewReady(root)).not.toThrow();
  });
  it("refuses without .dev.vars, because the production BETTER_AUTH_URL would apply", () => {
    build({});
    expect(() => assertPreviewReady(root)).toThrow(/\.dev\.vars/);
  });
  it("refuses before the build exists", () => {
    devVars();
    expect(() => assertPreviewReady(root)).toThrow(/cf:build/);
  });
  it("refuses a build that embedded .env values, naming the keys and never the values", () => {
    devVars();
    build({ OPTIMOROUTE_API_KEY: "live-key-value" });
    const attempt = () => assertPreviewReady(root);
    expect(attempt).toThrow(/OPTIMOROUTE_API_KEY/);
    expect(attempt).not.toThrow(/live-key-value/);
  });
});
