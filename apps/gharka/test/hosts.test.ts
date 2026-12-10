import { SELF } from "cloudflare:test";
import { expect, test } from "vitest";
import { pageTransition } from "../src/lib/hosts";

test("each host serves its own home", async () => {
  expect(await (await SELF.fetch("http://localhost/")).text()).toContain('data-page="public-home"');
  const app = await SELF.fetch("http://app.localhost/", { redirect: "manual" });
  expect(app.headers.get("location")).toBe("/login");
});

test("the public host does not serve the app", async () => {
  for (const path of ["/app/", "/app", "/APP/", "/%61pp/", "/app%2F"]) {
    const res = await SELF.fetch(`http://localhost${path}`, { redirect: "manual" });
    expect(res.status, path).toBe(404);
  }
});

test("server routes are not rewritten", async () => {
  const res = await SELF.fetch("http://app.localhost/api/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test("an Origin header cannot switch the host", async () => {
  const res = await SELF.fetch("http://localhost/", { headers: { origin: "http://app.localhost" } });
  expect(await res.text()).toContain('data-page="public-home"');
});

// Spellings the router could still normalise into /app after the 404 check: none may render it.
test("no other spelling renders the app on the public host", async () => {
  for (const path of ["//app/", "/%2561pp/", "/%2Fapp/", "/\\app/"]) {
    // Rendering the app means its redirect to login, or one of its pages.
    const res = await SELF.fetch(`http://localhost${path}`, { redirect: "manual" });
    expect(res.headers.get("location") ?? "", path).not.toContain("login");
    expect(await res.text(), path).not.toContain('data-page="app-');
  }
});

test("the page cross-fade never runs on the app host", () => {
  expect(pageTransition("app.gharka.test")).toBe(false);
  expect(pageTransition(undefined)).toBe(false);
  const fade = pageTransition("gharka.test");
  expect(fade && fade.types({ pathChanged: true })).toEqual(["page"]);
  expect(fade && fade.types({ pathChanged: false })).toBe(false);
});
