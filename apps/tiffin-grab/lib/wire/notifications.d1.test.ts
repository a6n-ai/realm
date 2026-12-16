import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { clearFeed, getFeed, markRead } from "./notifications.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const user = async (k: string) => (await h.db.insert(s.users).values({ email: `bell_${k}@example.com`, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning())[0]!;
const as = (u: { id: string }) => ({ user: { id: u.id, role: "user", platformRole: null }, session: { activeOrganizationId: null } });

describe("notifications feed facade", () => {
  it("serves, marks and clears only the signed-in user's own feed", async () => {
    const a = await user("a");
    const b = await user("b");
    const [note] = await h.db.insert(s.notifications).values({ userId: a.id, event: "order_created", title: "Hello", body: "x", createdAt: 1000 } as never).returning();
    current = as(b);
    await expect(getFeed(a.id)).rejects.toThrow(/not found/i);
    await expect(markRead(a.id, [note!.id])).rejects.toThrow();
    await expect(clearFeed(a.id)).rejects.toThrow();
    current = null;
    await expect(getFeed(a.id)).rejects.toThrow();
    current = as(a);
    expect((await getFeed(a.id)).unread).toBe(1);
    expect(await markRead(a.id, [note!.id])).toBe(1);
    expect(await clearFeed(a.id)).toBeGreaterThanOrEqual(0);
  });
});
