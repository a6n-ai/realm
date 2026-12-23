import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { acquireLease, readLeaseValue, releaseLease, renewLease, writeLeaseValue } from "../lease.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h?.close(); });
beforeEach(async () => { await h.d1.exec("delete from runtime_leases"); });

it("only one holder owns a key until it is released", async () => {
  expect(await acquireLease("k1", "a", 60_000)).toBe(true);
  expect(await acquireLease("k1", "b", 60_000)).toBe(false);
  await releaseLease("k1", "b");
  expect(await acquireLease("k1", "b", 60_000)).toBe(false);
  await releaseLease("k1", "a");
  expect(await acquireLease("k1", "b", 60_000)).toBe(true);
});

it("an expired lease can be taken over", async () => {
  expect(await acquireLease("k2", "a", 30)).toBe(true);
  await new Promise((r) => setTimeout(r, 80));
  expect(await acquireLease("k2", "b", 60_000)).toBe(true);
  expect(await renewLease("k2", "a", 60_000)).toBe(false);
});

it("five concurrent callers: exactly one wins", async () => {
  const got = await Promise.all(["a", "b", "c", "d", "e"].map((h2) => acquireLease("k3", h2, 60_000)));
  expect(got.filter(Boolean)).toHaveLength(1);
});

it("a value shares its key with a lease without touching it", async () => {
  expect(await acquireLease("k4", "a", 60_000)).toBe(true);
  await writeLeaseValue("k4", "v1");
  expect(await readLeaseValue("k4")).toBe("v1");
  expect(await acquireLease("k4", "b", 60_000)).toBe(false);
});
