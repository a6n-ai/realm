import { SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { pageTransition, refusedOnPublicHost } from "../src/lib/hosts";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations);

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

test("a customer can ask for a sign-in code on the public host, and staff sign-in cannot be reached there", async () => {
  const code = await SELF.fetch("http://localhost/api/auth/email-otp/send-verification-otp", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: JSON.stringify({ email: "nobody@example.com", type: "sign-in" }),
  });
  expect(code.status).toBe(200);
  const staff = await SELF.fetch("http://localhost/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: JSON.stringify({ email: "a@example.com", password: "x" }),
  });
  expect(staff.status).toBe(404);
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

test("the public host serves the support chat routes", () => {
  expect(refusedOnPublicHost(new URL("https://gharka.a6n.ai/api/realtime/token"))).toBe(false);
  expect(refusedOnPublicHost(new URL("https://gharka.a6n.ai/api/tickets/files/tms_x/0"))).toBe(false);
});

test("the page cross-fade never runs on the app host", () => {
  expect(pageTransition("app.gharka.test")).toBe(false);
  expect(pageTransition(undefined)).toBe(false);
  const fade = pageTransition("gharka.test");
  expect(fade && fade.types({ pathChanged: true })).toEqual(["page"]);
  expect(fade && fade.types({ pathChanged: false })).toBe(false);
});
