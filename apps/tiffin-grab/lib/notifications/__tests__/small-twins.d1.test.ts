import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { getTrackedEmailEventsD1, setTrackedEmailEventsD1 } from "../tracked-email-events.d1";
import { activeCustomers } from "../active-customers.d1";
import { ensureCutoffTemplates } from "../cutoff-template.d1";
import { getFeed, markRead } from "../feed.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.app).values({} as never);
});
afterAll(async () => { await h.close(); });

describe("small notification twins on D1", () => {
  it("tracked events drop account events and dedupe", async () => {
    await setTrackedEmailEventsD1(h.db, ["order_activated", "order_activated", "otp_login", ""]);
    const got = await getTrackedEmailEventsD1(h.db);
    expect(got).toContain("order_activated");
    expect(got.filter((e) => e === "order_activated")).toHaveLength(1);
    expect(got).not.toContain("otp_login");
  });

  it("cutoff templates insert once and never overwrite a staff edit", async () => {
    await ensureCutoffTemplates(h.db);
    await h.db.update(s.notificationTemplate).set({ subject: "Staff wording" } as never).where(eq(s.notificationTemplate.channel, "in_app"));
    await ensureCutoffTemplates(h.db);
    const rows = await h.db.select().from(s.notificationTemplate).where(eq(s.notificationTemplate.event, "cutoff_changed" as never));
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.channel === "in_app")?.subject).toBe("Staff wording");
  });

  it("active customers lists users with a running plan", async () => {
    const { user } = await seedOrder(h.db, "active");
    const { user: pendingUser } = await seedOrder(h.db);
    const ids = (await activeCustomers(h.db)).map((r) => r.userId);
    expect(ids).toContain(user.id);
    expect(ids).not.toContain(pendingUser.id);
  });

  it("feed reads and marks only the viewer's own rows", async () => {
    const { user } = await seedOrder(h.db);
    await h.db.insert(s.notifications).values({ userId: user.id, title: "t", body: "b" } as never);
    expect((await getFeed(h.db, user.id)).unread).toBe(1);
    expect(await markRead(h.db, "someone-else")).toBe(0);
    expect(await markRead(h.db, user.id)).toBe(1);
  });
});
