import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { claimDue, nextDueIn, settle } from "../outbox-claim.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
async function seed(count: number, over: Partial<typeof schema.relayOutbox.$inferInsert> = {}) {
  const tag = `t${++seq}`;
  const rows = Array.from({ length: count }, (_, i) => ({ idempotencyKey: `${tag}-${i}`, recipientEmail: "a@b.ca", stream: "transactional", payload: { event: null, locale: "en", vars: {} }, nextAttemptAt: Date.now() - 1000, ...over }));
  // 100 bound params per statement on D1: five rows per insert.
  for (let i = 0; i < rows.length; i += 5) await h.db.insert(schema.relayOutbox).values(rows.slice(i, i + 5) as never);
  return tag;
}
const clear = () => h.d1.exec(`delete from relay_outbox`);

describe("relay outbox claim", () => {
  it("two forwarders claiming at once never share a row", async () => {
    await clear();
    await seed(20);
    const [a, b] = await Promise.all([claimDue(h.db, 10), claimDue(h.db, 10)]);
    const ids = [...a, ...b].map((r) => r.id);
    expect(ids).toHaveLength(20);
    expect(new Set(ids).size).toBe(20);
    expect(await claimDue(h.db, 10)).toHaveLength(0);
  });

  it("settle writes while the lease holds and refuses after the row was re-claimed", async () => {
    await clear();
    await seed(1);
    const t0 = Date.now();
    const [first] = await claimDue(h.db, 1, t0);
    expect(await claimDue(h.db, 1, t0 + 1)).toHaveLength(0);
    const [second] = await claimDue(h.db, 1, first!.leaseAt + 1);
    expect(second!.id).toBe(first!.id);
    expect(await settle(h.db, first!, { status: "sent", sentAt: 1 })).toBe(false);
    expect(await settle(h.db, second!, { status: "sent", sentAt: 2, lastError: null })).toBe(true);
    expect(await settle(h.db, second!, { status: "failed" })).toBe(false);
  });

  it("claims only pending rows that are due and reports the wait for the next", async () => {
    await clear();
    await seed(1, { status: "sent" });
    await seed(1, { nextAttemptAt: Date.now() + 60_000 });
    expect(await claimDue(h.db, 10)).toHaveLength(0);
    const wait = await nextDueIn(h.db);
    expect(wait).toBeGreaterThan(50_000);
    await clear();
    expect(await nextDueIn(h.db)).toBeNull();
  });

  it("payload comes back parsed and a backoff settle moves the row out of the due window", async () => {
    await clear();
    await seed(1);
    const [row] = await claimDue(h.db, 1);
    expect((row!.payload as { locale: string }).locale).toBe("en");
    expect(await settle(h.db, row!, { attempts: 1, lastError: "boom", nextAttemptAt: Date.now() + 30_000 })).toBe(true);
    expect(await claimDue(h.db, 1)).toHaveLength(0);
  });
});
