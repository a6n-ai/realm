import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { CLAIM_LEASE_MS, drainOnce, drainPending } from "../drain.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;
const clearPending = () => h.db.delete(s.notificationOutbox).where(inArray(s.notificationOutbox.status, ["pending", "processing"]));

describe("drain on D1", () => {
  it("claims transactional before marketing, records sent/skipped/retries/failed, and runs beforeSend", async () => {
    await clearPending();
    const k = tag();
    const past = Date.now() - 10_000;
    const [mkt, tx, skipped, refused, failing] = await h.db
      .insert(s.notificationOutbox)
      .values([
        { channel: "email", kind: "marketing", recipientEmail: `m_${k}@example.com`, payload: { title: "M", body: "m" }, nextAttemptAt: past - 5000 },
        { channel: "email", kind: "transactional", recipientEmail: `t_${k}@example.com`, payload: { title: "T", body: "t" }, nextAttemptAt: past },
        { channel: "in_app", kind: "transactional", payload: { title: "S", body: "s" }, nextAttemptAt: past },
        { channel: "email", kind: "transactional", recipientEmail: `r_${k}@example.com`, payload: { title: "R", body: "r" }, nextAttemptAt: past },
        { channel: "email", kind: "transactional", recipientEmail: `f_${k}@example.com`, payload: { title: "F", body: "f" }, nextAttemptAt: past },
      ] as never)
      .returning();

    const order: string[] = [];
    const outcomes: { id: string; status: string; skipped?: boolean }[] = [];

    const n = await drainPending(h.db, {
      maxAttempts: 2,
      beforeSend: async (row) => (row.id === refused!.id ? "opted out at send time" : null),
      onProcessed: async (row, outcome) => { outcomes.push({ id: row.id, status: outcome.status, skipped: outcome.skipped }); },
      handlers: {
        email: async (row) => {
          order.push(row.id);
          if (row.id === failing!.id) throw new Error("provider down");
          return { providerMessageId: `msg_${row.id}` };
        },
        in_app: async () => null,
        sms: undefined,
        whatsapp: undefined,
      },
    });

    expect(n).toBe(5);
    // Transactional rows ran before the older marketing row.
    expect(order.indexOf(tx!.id)).toBeLessThan(order.indexOf(mkt!.id));

    const byId = new Map((await h.db.select().from(s.notificationOutbox).where(inArray(s.notificationOutbox.id, [mkt!.id, tx!.id, skipped!.id, refused!.id, failing!.id]))).map((r) => [r.id, r]));
    expect(byId.get(tx!.id)).toMatchObject({ status: "sent", providerMessageId: `msg_${tx!.id}`, attempts: 1 });
    expect(byId.get(skipped!.id)).toMatchObject({ status: "sent", lastError: "skipped: no template", attempts: 1 });
    expect(byId.get(refused!.id)).toMatchObject({ status: "failed", lastError: "opted out at send time", attempts: 1 });
    expect(byId.get(failing!.id)).toMatchObject({ status: "pending", lastError: "provider down", attempts: 1 });
    expect(byId.get(failing!.id)!.nextAttemptAt).toBeGreaterThan(Date.now());
    expect(outcomes.find((o) => o.id === skipped!.id)).toMatchObject({ status: "sent", skipped: true });
    expect(outcomes.find((o) => o.id === refused!.id)).toMatchObject({ status: "failed" });

    // Second attempt after backoff elapses marks failing row permanently failed.
    await h.db.update(s.notificationOutbox).set({ nextAttemptAt: Date.now() - 1 }).where(eq(s.notificationOutbox.id, failing!.id));
    await drainOnce(h.db, {
      maxAttempts: 2,
      onProcessed: async (row, outcome) => { outcomes.push({ id: row.id, status: outcome.status }); },
      handlers: { email: async () => { throw new Error("still down"); }, in_app: undefined, sms: undefined, whatsapp: undefined },
    });
    const [failedFinal] = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.id, failing!.id));
    expect(failedFinal).toMatchObject({ status: "failed", attempts: 2, lastError: "still down" });
  });

  it("claims atomically without double-sending, fails exhausted leases, and honours leaseHeld", async () => {
    await clearPending();
    const k = tag();
    const past = Date.now() - 10_000;
    const [fresh, exhausted, raceRow] = await h.db
      .insert(s.notificationOutbox)
      .values([
        { channel: "email", recipientEmail: `c1_${k}@example.com`, payload: { title: "1", body: "1" }, nextAttemptAt: past },
        { channel: "email", status: "processing", attempts: 2, recipientEmail: `ex_${k}@example.com`, payload: { title: "2", body: "2" }, nextAttemptAt: past },
        { channel: "email", recipientEmail: `race_${k}@example.com`, payload: { title: "3", body: "3" }, nextAttemptAt: past },
      ] as never)
      .returning();

    // Concurrent drains: exhausted fails in place; fresh + raceRow are claimed once total.
    const sentIds: string[] = [];
    const processed: { id: string; status: string }[] = [];
    let releaseRace!: () => void;
    const raceWait = new Promise<void>((r) => { releaseRace = r; });

    const p1 = drainOnce(h.db, {
      maxAttempts: 2,
      onProcessed: async (row, o) => { processed.push({ id: row.id, status: o.status }); },
      handlers: {
        email: async (row) => {
          sentIds.push(row.id);
          if (row.id === raceRow!.id) {
            // Simulate lease expiration + reclaim by another tick before this handler finishes.
            await h.db
              .update(s.notificationOutbox)
              .set({ status: "sent", providerMessageId: "winner", nextAttemptAt: Date.now() + CLAIM_LEASE_MS })
              .where(eq(s.notificationOutbox.id, raceRow!.id));
            await raceWait;
          }
          return { providerMessageId: "stale-loser" };
        },
        in_app: undefined,
        sms: undefined,
        whatsapp: undefined,
      },
    });
    const p2 = drainOnce(h.db, {
      maxAttempts: 2,
      handlers: { email: async (row) => { sentIds.push(row.id); return { providerMessageId: "p2" }; }, in_app: undefined, sms: undefined, whatsapp: undefined },
    });
    releaseRace();
    await Promise.all([p1, p2]);

    expect(sentIds.filter((id) => id === exhausted!.id)).toHaveLength(0);
    expect(sentIds.filter((id) => id === fresh!.id)).toHaveLength(1);
    expect(processed.find((p) => p.id === exhausted!.id)).toMatchObject({ status: "failed" });
    const [exRow] = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.id, exhausted!.id));
    expect(exRow!.status).toBe("failed");

    // Stale tick did not overwrite "winner" because leaseHeld failed.
    const [rRow] = await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.id, raceRow!.id));
    expect(rRow!.providerMessageId).toBe("winner");
    expect(processed.find((p) => p.id === raceRow!.id)).toBeUndefined();
    void vi;
  });
});
