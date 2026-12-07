import { SELF } from "cloudflare:test";
import { expect, test } from "vitest";

test("each host serves its own home", async () => {
  expect(await (await SELF.fetch("http://localhost/")).text()).toContain('data-page="public-home"');
  expect(await (await SELF.fetch("http://app.localhost/")).text()).toContain('data-page="app-index"');
});

test("the public host does not serve the app", async () => {
  for (const path of ["/app/", "/app", "/APP/", "/%61pp/", "/app%2F"]) {
    const res = await SELF.fetch(`http://localhost${path}`, { redirect: "manual" });
    expect(await res.text(), path).not.toContain('data-page="app-index"');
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
    const res = await SELF.fetch(`http://localhost${path}`);
    expect(await res.text(), path).not.toContain('data-page="app-index"');
  }
});
