import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { clearFeed, getFeed, markRead } from "../feed.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let seq = 0;
const tag = () => `${Date.now().toString(36)}_${(seq += 1)}`;
const seedUser = async (k: string) =>
  (await h.db.insert(s.users).values({ email: `feed_${k}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;

describe("feed on D1", () => {
  it("lists newest 30, tracks unread count, marks read, and clears feed", async () => {
    const u = await seedUser(tag());
    const inserted = [];
    for (let i = 0; i < 35; i++) {
      const [row] = await h.db
        .insert(s.notifications)
        .values({
          userId: u.id,
          event: "order_created",
          title: `N${i}`,
          body: `Body ${i}`,
          createdAt: 1000 + i,
        } as never)
        .returning();
      inserted.push(row!);
    }

    const feed = await getFeed(h.db, u.id);
    expect(feed.items).toHaveLength(30);
    expect(feed.items[0]!.title).toBe("N34");
    expect(feed.unread).toBe(35);

    expect(await markRead(h.db, u.id, [inserted[34]!.id, inserted[33]!.id])).toBe(2);
    expect(await markRead(h.db, u.id, [inserted[34]!.id])).toBe(0);
    expect((await getFeed(h.db, u.id)).unread).toBe(33);

    expect(await markRead(h.db, u.id)).toBe(33);
    expect((await getFeed(h.db, u.id)).unread).toBe(0);

    expect(await clearFeed(h.db, u.id, [inserted[0]!.id])).toBe(1);
    expect(await clearFeed(h.db, u.id)).toBe(34);
    expect(await getFeed(h.db, u.id)).toEqual({ items: [], unread: 0 });
  });

  it("isolates every read, markRead, and clearFeed call to the owning userId, and supports >100 ids", async () => {
    const owner = await seedUser(tag());
    const other = await seedUser(tag());
    const [otherItem] = await h.db
      .insert(s.notifications)
      .values({ userId: other.id, event: "payment_received", title: "Private", body: "Secret" } as never)
      .returning();

    const bulkIds: string[] = [];
    for (let i = 0; i < 110; i++) {
      const [row] = await h.db
        .insert(s.notifications)
        .values({ userId: owner.id, event: "order_created", title: `B${i}`, body: "x" } as never)
        .returning();
      bulkIds.push(row!.id);
    }

    // Owner cannot touch other's notification even by passing its exact id.
    expect(await markRead(h.db, owner.id, [otherItem!.id])).toBe(0);
    expect(await clearFeed(h.db, owner.id, [otherItem!.id])).toBe(0);
    expect((await h.db.select().from(s.notifications).where(eq(s.notifications.id, otherItem!.id)))[0]!.readAt).toBeNull();

    // >100 publicIds work cleanly via json_each.
    expect(await markRead(h.db, owner.id, bulkIds)).toBe(110);
    expect(await clearFeed(h.db, owner.id, bulkIds)).toBe(110);
    expect((await getFeed(h.db, other.id)).unread).toBe(1);
  });
});
