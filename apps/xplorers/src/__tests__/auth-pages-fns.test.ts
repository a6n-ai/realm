import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Every handler here serves a public page; server-fns.test.ts already forces publicAccess first.
describe("auth pages server functions", () => {
  const text = readFileSync("src/lib/auth-pages.fns.ts", "utf8");
  it.each(["loadLogin", "loadSignup", "checkSetPassword", "loadNoAccess"])("exports %s", (name) => {
    expect(text).toMatch(new RegExp(`export const ${name} = createServerFn`));
  });
  it("gives every public handler a reason", () => {
    expect([...text.matchAll(/publicAccess\("([^"]{15,})"\)/g)]).toHaveLength(4);
  });
});
