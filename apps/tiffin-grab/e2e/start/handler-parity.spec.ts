import { expect, test } from "@playwright/test";
import { expectSameAnswer, NEXT_URL, START_URL, type Ask } from "../helpers/parity";

// Addresses other programs read: the TanStack Worker has to answer them exactly as Next does.
const json = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const PUBLIC_API: Ask[] = [
  { path: "/api/public/v1/contact", prerendered: true },
  ...["delivery", "delivery/check?postal=M5V%202T6", "delivery/check?postal=bad", "docs", "faq", "health", "menu", "openapi.json", "plans", "promotions", "referral"].map((p) => ({ path: `/api/public/v1/${p}` })),
  { path: "/api/public/v1/plans", method: "OPTIONS" },
  { path: "/api/public/v1/plans", method: "HEAD" },
  { path: "/api/public/v1/plans", method: "PUT" },
  { path: "/api/webhooks/ses" },
  { path: "/api/webhooks/stripe" },
  { path: "/api/public/mcp" },
  { path: "/api/public/mcp", method: "OPTIONS" },
  { path: "/api/public/mcp", method: "POST", headers: json, data: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) },
];

for (const ask of PUBLIC_API) {
  test(`${ask.method ?? "GET"} ${ask.path} answers as on Next`, async ({ playwright }) => {
    const next = await expectSameAnswer(playwright, ask);
    expect(next.status).toBeLessThan(500);
  });
}

test("an address the public API does not have is missing on both", async ({ request }) => {
  for (const base of [NEXT_URL, START_URL]) expect((await request.get(`${base}/api/public/v1/nope`)).status(), base).toBe(404);
});
