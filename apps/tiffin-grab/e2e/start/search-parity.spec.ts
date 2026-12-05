import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { expectSameAnswer, NEXT_URL, START_URL, type Ask } from "../helpers/parity";
import { expectServedByStart } from "../helpers/served-by";

// What crawlers, agents and shared links ask for.
const markdown = { accept: "text/markdown" };
const ASKS: Ask[] = [
  { path: "/robots.txt" },
  { path: "/sitemap.xml" },
  { path: "/llms.txt" },
  { path: "/pricing.md" },
  { path: "/agents-md" },
  { path: "/q/NOSUCHCODE" },
  { path: "/r/K7M2QX" },
  { path: "/r/not-a-code" },
  // Next's headers() lays the page's cache rule over the markdown; TanStack keeps the five minutes the handler asks for.
  ...["/", "/pricing", "/faq", "/locations"].map((path) => ({ path, headers: markdown, unlike: ["cache-control", "link"] })),
  { path: "/.well-known/api-catalog" },
  // The index carries a digest of the skill file, whose text names the origin.
  { path: "/.well-known/agent-skills/index.json", prerendered: true, mask: /sha256:[0-9a-f]{64}/g },
  ...["agent-skills/tiffin-grab/SKILL.md", "ai-catalog.json", "mcp/server-card.json", "poppy.json"].map((p) => ({ path: `/.well-known/${p}`, prerendered: true })),
];

for (const ask of ASKS) {
  test(`${ask.path}${ask.headers ? " as markdown" : ""} answers as on Next`, async ({ playwright }) => {
    const next = await expectSameAnswer(playwright, ask);
    expect(next.status).toBeLessThan(500);
  });
}

// A PDF carries the moment it was made, so the bytes are not compared.
test("the weekly menu downloads as a PDF on both", async ({ request }) => {
  const answers = [];
  for (const base of [NEXT_URL, START_URL]) {
    const res = await request.get(`${base}/menu/weekly/pdf`);
    if (base === START_URL) expectServedByStart(res as never);
    const body = await res.body();
    answers.push({ status: res.status(), type: res.headers()["content-type"], file: res.headers()["content-disposition"], pdf: body.subarray(0, 4).toString() });
  }
  expect([200, 404]).toContain(answers[0]!.status);
  if (answers[0]!.status === 200) expect(answers[0]).toMatchObject({ type: "application/pdf", pdf: "%PDF" });
  expect(answers[1]).toEqual(answers[0]);
});

// The Next preview pins its Host, so the second site is checked here only.
test("HealthGrab names its own sitemap and lists only its own pages", async ({ request }) => {
  const headers = { host: "health.tiffingrab.ca" };
  const robots = await request.get(`${START_URL}/robots.txt`, { headers });
  expect(await robots.text()).toMatch(/Sitemap: \S*health\.\S*\/sitemap\.xml|Sitemap: http:\/\/localhost:8788\/sitemap\.xml/);
  const urls = [...(await (await request.get(`${START_URL}/sitemap.xml`, { headers })).text()).matchAll(/<loc>[^<]*?(\/[^/<]*)<\/loc>/g)].map((m) => m[1]);
  expect(urls).toContain("/pricing");
  expect(urls).not.toContain("/locations");
});

test("the skill index carries the digest of the skill file served beside it", async ({ request }) => {
  const index = await (await request.get(`${START_URL}/.well-known/agent-skills/index.json`)).json();
  const skill = await (await request.get(`${START_URL}/.well-known/agent-skills/tiffin-grab/SKILL.md`)).body();
  expect(index.skills[0].digest).toBe(`sha256:${createHash("sha256").update(skill).digest("hex")}`);
});
