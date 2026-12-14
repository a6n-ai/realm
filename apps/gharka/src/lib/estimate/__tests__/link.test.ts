import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { actorOf, insertOrg } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createEstimateLink, resolveEstimateLink } from "../link";
import { estimateLinkSchema } from "../schemas";

const db = () => getDb(env);
const choices = { plan: "balanced", portion: "medium" as const, meals: "lunch,dinner", freq: "frq_1", days: 26 };
const actor = actorOf("usr_est", "Staff", "owner");
let org: string;

beforeAll(async () => {
  await applyMigrations();
  org = await insertOrg();
});

test("a link round-trips to the plan builder's last step, with only the picks in it", async () => {
  // Extra fields on the input must never reach the stored target.
  const extra = { ...choices, start: "2026-12-20", name: "Sara", phone: "0501234567" };
  const code = await createEstimateLink(db(), org, extra, actor);
  expect(code).toHaveLength(8);
  const target = await resolveEstimateLink(db(), ` ${code.toLowerCase()} `);
  expect(target).toBe("/plan?plan=balanced&portion=medium&meals=lunch%2Cdinner&freq=frq_1&days=26&step=3");
});

test("unknown and malformed codes resolve to nothing", async () => {
  for (const code of ["ZZZZZZZZ", "", "short", "ABCDEFG1", "../../plan"]) expect(await resolveEstimateLink(db(), code)).toBeNull();
});

test("a stored target that is not the plan builder is never followed", async () => {
  for (const [code, target] of [["AAAAAAAA", "/.//evil.test"], ["BBBBBBBB", "//evil.test"], ["CCCCCCCC", "/other?a=1"], ["DDDDDDDD", "https://evil.test/plan?x=1"]]) {
    await env.DB.prepare("insert into short_links (id, organization_id, code, target, created_at) values (?, ?, ?, ?, ?)")
      .bind(`lnk_${code}`, org, code, target, Date.now())
      .run();
    expect(await resolveEstimateLink(db(), code)).toBeNull();
  }
});

test("a code clash takes another code, and gives up after five", async () => {
  const taken = await createEstimateLink(db(), org, choices, actor, () => "EEEEEEEE");
  const next = [taken, "FFFFFFFF"];
  expect(await createEstimateLink(db(), org, choices, actor, () => next.shift()!)).toBe("FFFFFFFF");
  let tries = 0;
  await expect(createEstimateLink(db(), org, choices, actor, () => (tries++, taken))).rejects.toThrow();
  expect(tries).toBe(5);
});

test("the public host redirects a code to its target, and anything else to the plan builder", async () => {
  const code = await createEstimateLink(db(), org, choices, actor);
  const go = async (c: string) => {
    const res = await SELF.fetch(`http://localhost/q/${c}`, { redirect: "manual" });
    return [res.status, res.headers.get("location")];
  };
  expect(await go(code)).toEqual([302, await resolveEstimateLink(db(), code)]);
  expect(await go("ZZZZZZZZ")).toEqual([302, "/plan"]);
});

test("a link takes any size key, not only the first three", () => {
  expect(estimateLinkSchema.safeParse({ ...choices, portion: "xl" }).success).toBe(true);
  expect(estimateLinkSchema.safeParse({ ...choices, portion: "Not A Key" }).success).toBe(false);
});
