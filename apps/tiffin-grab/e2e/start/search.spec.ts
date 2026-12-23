import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { START_URL } from "../helpers/start-url";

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
