import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";

const requirePagePermission = vi.fn(async (_perms: Record<string, string[]>) => {});
vi.mock("@/lib/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
vi.mock("@/lib/auth/guards", () => ({ requirePagePermission }));

const { db } = await import("@/db/client");
const { notificationOutbox, users } = await import("@/db/schema");
const { getChannelCounts, getNotificationBuckets, getStatusCounts } = await import("../notifications.service");
const { epochBoundsWhere } = await import("@/lib/list/default-month");
const { notificationAnalytics } = await import("../notification-analytics-view");

const ORIGIN = Date.UTC(2031, 5, 10); // a month nothing else writes to
const RANGE = { from: String(ORIGIN), to: String(ORIGIN + 86_400_000) };
let recipient = 0n;
const ids: bigint[] = [];

beforeAll(async () => {
  const [u] = await db.insert(users).values({ email: `na-${Math.random().toString(36).slice(2)}@x.test`, name: "Na", role: "user" }).returning({ id: users.id });
  recipient = u!.id;
  const row = (status: string, lastError: string | null) => ({
    recipientId: recipient, channel: "email", event: "order_created", dedupeKey: `na-${Math.random()}`, status, lastError, createdAt: ORIGIN + 1000,
  });
  const inserted = await db
    .insert(notificationOutbox)
    .values([row("sent", null), row("sent", "skipped: no template"), row("failed", "boom"), row("pending", null)] as never)
    .returning({ id: notificationOutbox.id });
  ids.push(...inserted.map((r) => r.id));
});

afterAll(async () => {
  await db.delete(notificationOutbox).where(inArray(notificationOutbox.id, ids));
  await db.delete(users).where(inArray(users.id, [recipient]));
});

describe("notificationAnalytics", () => {
  it("checks notification:read before it reads anything, and a refusal returns no data", async () => {
    requirePagePermission.mockRejectedValueOnce(new Error("forbidden"));
    await expect(notificationAnalytics(RANGE)).rejects.toThrow("forbidden");
    expect(requirePagePermission).toHaveBeenLastCalledWith({ notification: ["read"] });
  });

  it("returns the numbers the services return for the same range", async () => {
    const where = epochBoundsWhere(notificationOutbox.createdAt, RANGE);
    const [buckets, channels, statuses] = await Promise.all([getNotificationBuckets(where), getChannelCounts(where), getStatusCounts(where)]);
    const out = await notificationAnalytics(RANGE);
    expect(out.items[0]).toMatchObject({ label: "Total queued", value: buckets.total });
    expect(buckets.total).toBe(4);
    expect(out.items.find((i) => i.label === "Failed")?.value).toBe(buckets.failed);
    expect(out.channels).toEqual(channels);
    expect(out.statuses).toEqual(statuses);
  });

  it("returns zeros for a range with no notifications, not an error", async () => {
    const out = await notificationAnalytics({ from: String(Date.UTC(2031, 8, 1)), to: String(Date.UTC(2031, 8, 2)) });
    expect(out.items.map((i) => i.value)).toEqual([0, 0, 0, 0]);
    expect(out.channels).toEqual([]);
    expect(out.statuses).toEqual([]);
  });
});
