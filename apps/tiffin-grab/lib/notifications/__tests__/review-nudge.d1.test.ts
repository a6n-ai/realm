import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { datesFor, seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";

const dispatched: string[] = [];
vi.mock("@foundry/google-reviews", async (orig) => ({
  ...(await orig<object>()),
  getGoogleReviewsConfig: async () => ({ installed: true, placeId: "p1" }),
  dispatchReviewNudge: async (a: { email: string }) => { dispatched.push(a.email); },
}));
vi.mock("@/lib/runtime/env", async (orig) => ({ ...(await orig<object>()), authSecret: () => "secret", appOrigin: () => "https://x.test" }));

import { runReviewNudges } from "../review-nudge-job.d1";
import { hasHadATiffin, reviewNudgeStoreD1 } from "../review-nudge.service.d1";

const NOW = Date.UTC(2026, 11, 30, 12);
let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); await h.db.insert(s.app).values({} as never); });
afterAll(async () => { await h.close(); });

describe("review nudges on D1", () => {
  it("store upserts keep the first timestamp and normalise the email", async () => {
    const store = reviewNudgeStoreD1(h.db);
    expect(await store.get("Fan@X.com")).toBeUndefined();
    await store.markSent("Fan@X.com");
    const first = (await store.get("fan@x.com"))!.sentAt!;
    await new Promise((r) => setTimeout(r, 5));
    await store.markSent("fan@x.com");
    expect((await store.get("fan@x.com"))!.sentAt!.getTime()).toBe(first.getTime());
    await store.markDone("fan@x.com");
    expect((await store.get("fan@x.com"))!.doneAt).toBeInstanceOf(Date);
    expect(await h.db.select().from(s.reviewNudges).where(eq(s.reviewNudges.email, "fan@x.com"))).toHaveLength(1);
  });

  it("only customers with a past scheduled delivery are asked, once, and opted-out ones never", async () => {
    const a = await seedOrder(h.db, "active");
    await h.db.insert(s.deliveries).values(datesFor(a.order, 2) as never);
    const b = await seedOrder(h.db, "active");
    await h.db.insert(s.deliveries).values(datesFor(b.order, 1) as never);
    await h.db.update(s.users).set({ notifyEmail: false } as never).where(eq(s.users.id, b.user.id));
    const c = await seedOrder(h.db, "active");

    expect(await hasHadATiffin(h.db, a.user.id, NOW)).toBe(true);
    expect(await hasHadATiffin(h.db, c.user.id, NOW)).toBe(false);
    expect(await hasHadATiffin(h.db, a.user.id, Date.UTC(2026, 11, 20))).toBe(false);

    expect(await runReviewNudges(h.db, NOW)).toEqual({ candidates: 1 });
    expect(dispatched).toEqual([a.user.email]);

    await reviewNudgeStoreD1(h.db).markSent(a.user.email!);
    expect(await runReviewNudges(h.db, NOW)).toEqual({ candidates: 0 });
  });
});
