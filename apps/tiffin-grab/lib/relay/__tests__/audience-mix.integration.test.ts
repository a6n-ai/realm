// @vitest-db
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { contactList, contactListMember, customerGroupMembers, customerGroups, orders, payments, users } from "@/db/schema";
import { countAudience, resolveAudiencePage, type HookRecipient } from "@/lib/relay/audience";
import { audienceValue, emptySelection } from "@/lib/relay/audience-value";

vi.mock("@/lib/auth", () => ({ auth: async () => null }));

const MARK = "mix-int";
const EXPRESS_AT = 1_700_000_000_000;
const PURCHASE_AT = 1_750_000_000_000;
const DEPS = ["SUB-MIXPAID01"];
const PFX = "mixpaid";
const userIds: bigint[] = [];
const listIds: bigint[] = [];
let groupId: bigint;
let groupPublicId: string;
let express: string;
let purchase: string;

const mail = (tag: string) => `${MARK}-${tag}@example.test`;

async function makeList(tag: string, consentSource: "express_optin" | "purchase", consentAt: number, members: { email: string; name?: string; unsubscribedAt?: number }[]) {
  const [list] = await db.insert(contactList).values({ name: `${MARK} ${tag}`, consentSource, consentAt }).returning({ id: contactList.id, publicId: contactList.publicId });
  listIds.push(list!.id);
  await db.insert(contactListMember).values(members.map((m) => ({ listId: list!.id, ...m })));
  return list!.publicId;
}

async function everyone(value: string, limit = 2): Promise<HookRecipient[]> {
  const out: HookRecipient[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof resolveAudiencePage>> = await resolveAudiencePage(value, cursor, limit);
    expect(page.recipients.length).toBeLessThanOrEqual(limit);
    out.push(...page.recipients);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return out;
}

const chosen = (over: Partial<ReturnType<typeof emptySelection>>) => audienceValue({ ...emptySelection(), ...over })!;

beforeAll(async () => {
  const { makeTripOrder } = await import("@/lib/services/__tests__/trip-fixture");
  const makeUser = async (tag: string, over: Partial<typeof users.$inferInsert> = {}) => {
    const [u] = await db.insert(users).values({ name: `${MARK} ${tag}`, email: mail(tag), role: "user", status: "active", ...over }).returning({ id: users.id });
    userIds.push(u!.id);
    return u!.id;
  };
  const buyer = await makeUser("buyer");
  await makeUser("optout", { notifyEmail: false });
  const [g] = await db.insert(customerGroups).values({ name: `${MARK} group`, filters: {} }).returning({ id: customerGroups.id, publicId: customerGroups.publicId });
  groupId = g!.id;
  groupPublicId = g!.publicId;
  await db.insert(customerGroupMembers).values([{ groupId, userId: buyer }]);
  const { order } = await makeTripOrder(DEPS[0]!, PFX);
  await db.update(orders).set({ userId: buyer }).where(eq(orders.id, order.id));
  await db.insert(payments).values({ orderId: order.id, amount: "9.00", method: "stripe", status: "paid" });

  express = await makeList("express", "express_optin", EXPRESS_AT, [
    { email: mail("ann"), name: "Ann Lee" },
    // The same address as the buyer, typed differently.
    { email: ` ${mail("buyer").toUpperCase()} ` },
    { email: mail("optout") },
    { email: mail("left"), unsubscribedAt: 1 },
    { email: mail("gone") },
  ]);
  purchase = await makeList("purchase", "purchase", PURCHASE_AT, [
    { email: mail("ann") },
    { email: mail("bob"), name: "Bob" },
    // Unsubscribed on this list, so it is not mailed through the other one either.
    { email: mail("gone"), unsubscribedAt: 1 },
  ]);
});

afterAll(async () => {
  const { resetTrips } = await import("@/lib/services/__tests__/trip-fixture");
  for (const dep of DEPS) await resetTrips(dep, PFX);
  if (listIds.length) {
    await db.delete(contactListMember).where(inArray(contactListMember.listId, listIds));
    await db.delete(contactList).where(inArray(contactList.id, listIds));
  }
  await db.delete(customerGroupMembers).where(eq(customerGroupMembers.groupId, groupId));
  await db.delete(customerGroups).where(eq(customerGroups.id, groupId));
  await db.delete(users).where(inArray(users.id, userIds));
});

describe("resolveAudiencePage with several sources", () => {
  it("sends each address once across lists and groups, paged by email", async () => {
    const all = await everyone(chosen({ lists: [express, purchase], groups: [groupPublicId] }));
    expect(all.map((r) => r.email)).toEqual([mail("ann"), mail("bob"), mail("buyer")]);
  });

  it("keeps express consent over implied, and dates implied consent from the list or the purchase", async () => {
    const all = await everyone(chosen({ lists: [express, purchase] }));
    expect(all.find((r) => r.email === mail("ann"))).toMatchObject({ firstName: "Ann", lastName: "Lee", consent: "express", consentAt: EXPRESS_AT });
    expect(all.find((r) => r.email === mail("bob"))).toMatchObject({ consent: "implied", consentAt: PURCHASE_AT });
  });

  it("leaves out unsubscribed list members and customers who turned email off", async () => {
    const emails = (await everyone(chosen({ lists: [express] }))).map((r) => r.email);
    expect(emails).toEqual([mail("ann"), mail("buyer")]);
  });

  it("counts exactly who it would send to", async () => {
    expect(await countAudience(chosen({ lists: [express, purchase], groups: [groupPublicId] }))).toBe(3);
    expect(await countAudience(chosen({ lists: ["ctl_missing"] }))).toBe(0);
    expect(await countAudience(null)).toBe(0);
  });
});
