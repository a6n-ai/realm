import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { applyMigrations } from "../../../test/migrate";
import { getDb } from "../../db/client";
import { withinLimit } from "../rate-limit";

beforeAll(applyMigrations);

test("allows the count, refuses the next, and keeps keys apart", async () => {
  const db = getDb(env);
  const key = `coupon:test-${Date.now()}`;
  const results = [];
  for (let i = 0; i < 4; i += 1) results.push(await withinLimit(db, key, 3));
  expect(results).toEqual([true, true, true, false]);
  expect(await withinLimit(db, `${key}:other`, 3)).toBe(true);
});
