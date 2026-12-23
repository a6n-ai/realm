import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { bridgeActionModule, serverActions } from "../server-actions";

const bridge = (path: string) => bridgeActionModule(readFileSync(path, "utf8"), resolve(path));
const SPIKE = {
  "app/(dashboard)/dashboard/settings/cutoff/actions.ts": ["createCutoffChangeAction", "cancelCutoffChangeAction", "saveCategoryCutoffAction"],
  "app/(dashboard)/dashboard/settings/owner-assignment/actions.ts": ["saveMembership", "saveStrategy", "saveEntityStrategy"],
  "app/(dashboard)/dashboard/settings/google/actions.ts": ["saveGoogleKey", "removeGoogleKey", "testGoogleConnection"],
};
const created = (code: string) => code.match(/createServerFn\(\{ method: "POST" \}\)/g)?.length ?? 0;

describe("bridgeActionModule", () => {
  it.each(Object.entries(SPIKE))("%s: one server function per export, under the same names", (path, names) => {
    const out = bridge(path)!;
    expect(created(out)).toBe(names.length);
    for (const name of names) expect(out).toContain(`export function ${name}(`);
    // The original module is only reached from inside a handler, through its ?impl copy.
    expect(out).toContain(`${resolve(path)}?impl`);
    expect(out).not.toContain("use server");
    expect(out).not.toContain("staffAction");
  });

  it("tracks revalidation on the server and settles it in the browser", () => {
    const out = bridge("app/(dashboard)/dashboard/settings/google/actions.ts")!;
    expect(out).toContain("track(() => (impl.saveGoogleKey");
    expect(out).toContain("return settle(saveGoogleKey$fn(");
  });

  it("leaves a module without the directive alone", () => {
    expect(bridgeActionModule('import x from "y";\nexport async function a() {}', "/x.ts")).toBeNull();
    expect(bridgeActionModule('// says "use server" in a comment\nexport const a = 1;', "/x.ts")).toBeNull();
  });

  it("finds the directive anywhere in the prologue, as Next does", () => {
    expect(bridgeActionModule('"use strict";\n"use server";\nexport async function a() {}', "/x.ts")).toContain("export function a(");
  });

  it.each(["/app/x.js", "/app/x.mts", "/repo/node_modules/@foundry/x/actions.ts"])('fails the build for a "use server" module it cannot bridge (%s), rather than shipping it', (id) => {
    const transform = serverActions().transform as (this: unknown, code: string, id: string) => unknown;
    expect(() => transform.call({}, '"use server";\nexport async function a() {}', id)).toThrow(/use server/);
    expect(transform.call({}, '// mentions "use server"\nexport const a = 1;', id)).toBeNull();
  });

  it("reads the directive below a leading comment", () => {
    expect(bridgeActionModule('/** doc */\n"use server";\nexport async function a() {}', "/x.ts")).toContain("export function a(");
  });

  it("ignores type exports", () => {
    const out = bridgeActionModule('"use server";\nexport type T = string;\nexport interface I { a: 1 }\nexport async function a() {}', "/x.ts")!;
    expect(created(out)).toBe(1);
  });

  it.each([
    ["a const export", "export const a = async () => {};"],
    ["a sync function", "export function a() {}"],
    ["a re-export", 'export { a } from "./b";'],
    ["a default export", "export default async function () {}"],
    ["a class", "export class A {}"],
  ])("refuses %s, naming the file, instead of leaving server code in the browser", (_name, line) => {
    expect(() => bridgeActionModule(`"use server";\n${line}`, "/app/x/actions.ts")).toThrow(/\/app\/x\/actions\.ts/);
  });

  it('bridges every "use server" module in app and lib', () => {
    const files = execFileSync("git", ["ls-files"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f));
    const failures: string[] = [];
    let modules = 0;
    for (const f of files) {
      try {
        if (bridge(f) !== null) modules++;
      } catch (e) {
        failures.push((e as Error).message);
      }
    }
    expect(failures).toEqual([]);
    expect(modules).toBeGreaterThan(80);
  });
});
