import { expect, test } from "@playwright/test";
import { fromNext } from "../helpers/next-get";
import { expectSameAnswer, START_URL, type Ask } from "../helpers/parity";

// Next's redirects(): checked by a few of each shape. Its redirect carries the target as text, which no client reads.
const MOVED: Ask[] = ["/plans?utm=a", "/menu/weekly", "/me/profile", "/me/profile?section=x&y=1", "/trial", "/dashboard/holidays/abc123", "/dashboard/wallet", "/terms-and-conditions"].map((path) => ({ path, unlike: ["body", "content-type", "cache-control"] }));

for (const ask of MOVED) {
  test(`${ask.path} moves as on Next`, async ({ playwright }) => {
    const next = await expectSameAnswer(playwright, ask);
    expect([307, 308]).toContain(next.status);
  });
}

test("the public pages carry Next's link header", async ({ request }) => {
  for (const path of ["/", "/pricing", "/faq", "/locations"]) {
    const [next, start] = await Promise.all([fromNext(request, `http://localhost:8787${path}`), request.get(`${START_URL}${path}`)]);
    expect(next.headers().link, path).toContain(`rel="alternate"`);
    // Next appends the preload entries its own renderer adds; the declared value comes first.
    expect(next.headers().link, path).toContain(start.headers().link!);
  }
});

test("a hashed build file is kept for a year", async ({ request }) => {
  const html = await (await request.get(`${START_URL}/pricing`)).text();
  const asset = html.match(/\/assets\/[^"'\s]+\.js/)?.[0];
  expect(asset).toBeTruthy();
  const res = await request.get(`${START_URL}${asset}`);
  expect([res.status(), res.headers()["cache-control"]]).toEqual([200, "public, max-age=31536000, immutable"]);
});
