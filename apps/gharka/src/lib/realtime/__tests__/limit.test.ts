import { env } from "cloudflare:test";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { realtimeAllowed } from "../limit";

beforeAll(applyMigrations);
afterEach(() => vi.restoreAllMocks());

test("typing allows 120 a minute per user, then refuses; users are apart", async () => {
  const db = getDb(env);
  const user = `usr_lim_${Date.now()}`;
  let refused = 0;
  for (let i = 0; i < 125; i += 1) if (!(await realtimeAllowed(db, "typing", user))) refused += 1;
  expect(refused).toBe(5);
  expect(await realtimeAllowed(db, "typing", `${user}_other`)).toBe(true);
  expect(await realtimeAllowed(db, "token", user)).toBe(true);
});

test("a failing limiter lets the request through and logs", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const broken = { insert: () => { throw new Error("d1 down"); } } as never;
  expect(await realtimeAllowed(broken, "token", "usr_x")).toBe(true);
  expect(log).toHaveBeenCalled();
});
