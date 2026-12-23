import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runFrontDoor } from "../front-door-web";
import { LINK_HEADERS, REDIRECTS } from "../old-addresses";

const orgs = async () => ({ byCode: new Map<string, string>(), defaultId: "org_default" as string | null });
const handler = vi.fn(async () => new Response("page"));
const run = (path: string) => runFrontDoor(new Request(`http://localhost:3000${path}`), { orgs, handler });

beforeEach(() => vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000"));
afterEach(() => vi.unstubAllEnvs());

describe("old addresses on the TanStack Worker", () => {
  it("covers the moves Next made", () => expect(REDIRECTS.length).toBeGreaterThan(25));

  it.each(REDIRECTS)("$source moves to $destination, parameters and query kept", async ({ source, destination, permanent }) => {
    const res = await run(`${source.replace(":id", "abc%20123")}?a=1&a=2`);
    expect(res.status).toBe(permanent ? 308 : 307);
    const [path, own] = destination.replace(":id", "abc%20123").split("?");
    const to = new URL(res.headers.get("location")!, "http://localhost:3000");
    expect(to.pathname).toBe(path);
    expect(to.searchParams.getAll("a")).toEqual(["1", "2"]);
    for (const [key, value] of new URLSearchParams(own)) expect(to.searchParams.get(key)).toBe(value);
    expect(handler).not.toHaveBeenCalled();
  });

  it("keeps the visitor's keys where they were, as Next does", async () => {
    expect((await run("/me/profile?section=x&y=1")).headers.get("location")).toBe("/me/account?section=profile&y=1");
  });

  it.each(["/menu/weekly/pdf", "/plans/more", "/dashboard/holidays/a/b"])("%s is not an old address", async (path) => {
    expect((await run(path)).headers.get("location") ?? "").not.toMatch(/\/(menu$|pricing|dashboard\/settings\/holidays)/);
  });

  it.each(["/", "/pricing", "/faq", "/locations"])("%s names its other forms", async (path) => {
    const link = (await run(path)).headers.get("link");
    expect(link).toBe(LINK_HEADERS[path]);
    expect(link).toContain('type="text/markdown"');
  });

  it("no other page carries one", async () => expect((await run("/menu")).headers.get("link")).toBeNull());
});

/** Workers `_headers`: a path pattern line, then its indented headers. */
const assetRules = () => {
  const block = readFileSync("public/_headers", "utf8").split(/\n(?=\S)/).find((b) => b.startsWith("/assets/*"));
  return block?.split("\n").slice(1).map((l) => l.trim()).filter(Boolean);
};

describe("hashed build files", () => {
  // The detach first: a font also matches /*.woff2, and two rules' values would be joined.
  it("are kept for a year", () => expect(assetRules()).toEqual(["! Cache-Control", "Cache-Control: public, max-age=31536000, immutable"]));

  it("have the assets folder to themselves", () => expect(readdirSync("public")).not.toContain("assets"));
});
