import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { enqueue, enqueueMany } from "../enqueue.d1";
import { suppress } from "../suppression.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
let phoneSeq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;
const seedUser = async (k: string, over: Partial<typeof s.users.$inferInsert> = {}) =>
  (await h.db
    .insert(s.users)
    .values({
      email: `enq_${k}@example.com`,
      phone: `+1403${String(1000000 + (phoneSeq += 1)).slice(-7)}`,
      bauthCreatedAt: new Date(),
      bauthUpdatedAt: new Date(),
      ...over,
    } as never)
    .returning())[0]!;

describe("enqueue on D1", () => {
  it("enqueues resolved channels, honors dedupeKey, and chunks >100 recipients cleanly", async () => {
    const k = tag();
    const u = await seedUser(k);

    await enqueue(h.db, {
      event: "order_created",
      recipientId: u.id,
      title: "Order created",
      body: "Thanks",
      channels: ["email", "in_app"],
      dedupeKey: `ord:${k}`,
      data: { code: "D-1" },
    });
    // Repeat with the same dedupeKey: onConflictDoNothing skips duplicates.
    await enqueue(h.db, {
      event: "order_created",
      recipientId: u.id,
      title: "Order created",
      body: "Thanks",
      channels: ["email", "in_app"],
      dedupeKey: `ord:${k}`,
    });

    const rows = await h.db
      .select()
      .from(s.notificationOutbox)
      .where(like(s.notificationOutbox.dedupeKey, `ord:${k}:%`));
    expect(rows.map((r) => r.channel).sort()).toEqual(["email", "in_app"]);
    expect(rows.find((r) => r.channel === "email")?.recipientEmail).toBe(u.email);

    // >100 recipients in enqueueMany stays under D1's 100-param limit.
    const bulkUsers = [];
    for (let i = 0; i < 120; i++) {
      bulkUsers.push(await seedUser(`${k}_b${i}`));
    }
    const written = await enqueueMany(
      h.db,
      bulkUsers.map((bu, idx) => ({
        event: "menu_released",
        kind: "marketing",
        recipientId: bu.id,
        title: "Menu",
        body: "Live",
        channels: ["email", "in_app"],
        dedupeKey: `bulk_${k}_${idx}`,
      })),
    );
    expect(written).toBe(240);
    const persisted = await h.db
      .select()
      .from(s.notificationOutbox)
      .where(like(s.notificationOutbox.dedupeKey, `bulk_${k}_%`));
    expect(persisted).toHaveLength(240);
  });

  it("enforces prefs, notifyEmail fallback, and marketing vs all suppressions", async () => {
    const k = tag();
    const optedOutEmail = await seedUser(`${k}_no_email`, { notifyEmail: false });
    const prefBlocked = await seedUser(`${k}_pref`);
    await h.db.insert(s.notificationPrefs).values({
      userId: prefBlocked.id,
      channel: "in_app",
      kind: "marketing",
      enabled: false,
    } as never);

    const marketingSuppressed = await seedUser(`${k}_mkt`);
    await suppress(h.db, {
      address: marketingSuppressed.email,
      channel: "email",
      reason: "unsubscribe",
      scope: "marketing",
    });

    const allSuppressed = await seedUser(`${k}_all`);
    await suppress(h.db, {
      address: allSuppressed.email,
      channel: "email",
      reason: "SES hard bounce",
      scope: "all",
    });

    await enqueueMany(h.db, [
      { recipientId: optedOutEmail.id, title: "A", body: "B", channels: ["email", "in_app"], dedupeKey: `g1_${k}` },
      { recipientId: prefBlocked.id, kind: "marketing", title: "A", body: "B", channels: ["email", "in_app"], dedupeKey: `g2_${k}` },
      { recipientId: marketingSuppressed.id, kind: "marketing", title: "A", body: "B", channels: ["email"], dedupeKey: `g3_${k}` },
      { recipientId: marketingSuppressed.id, kind: "transactional", title: "A", body: "B", channels: ["email"], dedupeKey: `g4_${k}` },
      { recipientId: allSuppressed.id, kind: "transactional", title: "A", body: "B", channels: ["email", "in_app"], dedupeKey: `g5_${k}` },
    ]);

    const channelsFor = async (prefix: string) =>
      (await h.db.select().from(s.notificationOutbox).where(like(s.notificationOutbox.dedupeKey, `${prefix}:%`))).map((r) => r.channel);

    expect(await channelsFor(`g1_${k}`)).toEqual(["in_app"]);
    expect(await channelsFor(`g2_${k}`)).toEqual(["email"]);
    expect(await channelsFor(`g3_${k}`)).toEqual([]);
    expect(await channelsFor(`g4_${k}`)).toEqual(["email"]);
    expect(await channelsFor(`g5_${k}`)).toEqual(["in_app"]);
    expect(await h.db.select().from(s.notificationOutbox).where(eq(s.notificationOutbox.recipientId, allSuppressed.id))).toHaveLength(1);
  });
});
