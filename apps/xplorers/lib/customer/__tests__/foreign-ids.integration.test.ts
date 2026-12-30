import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inArray, like } from "drizzle-orm";
import { bookingWindow, occurrenceWindow, TEST_PRICING } from "@/lib/services/__tests__/test-fixtures";

// The signed-in family. The pages take it from the session; here it is a variable.
let signedIn: { id: string; role: string } | null = null;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => (signedIn ? { user: signedIn } : null) }));

const etransfer = { id: "etransfer", kind: "manual" as const, enabled: true, label: "e-Transfer", taxes: [], payeeHandle: "pay@example.test", instructions: "Send it" };
vi.mock("@/lib/services/app-settings.service", async (orig) => ({
  ...(await orig<typeof import("@/lib/services/app-settings.service")>()),
  getPaymentConfig: async () => ({ methods: [etransfer] }),
  getAppClock: async () => ({ timezone: "America/Toronto", currency: "CAD" }),
}));

// Local test DB.
const { db } = await import("@/db/d1/client");
const schema = await import("@/db/d1/schema");
const { payPageData } = await import("../pay.page-data");
const { ticketPageData } = await import("../support.page-data");

const MARK = "foreign-ids-it";
let a: { id: string; publicId: string }, b: { id: string; publicId: string };
let paymentPublicId: string, ticketPublicId: string;

const isNotFound = (e: unknown) => (e as { isNotFound?: boolean })?.isNotFound === true;
const refused = (p: Promise<unknown>) => p.then(() => false, isNotFound);

async function cleanup() {
  const ids = (await db.select({ id: schema.users.id }).from(schema.users).where(like(schema.users.email, `${MARK}-%`))).map((r) => r.id);
  if (!ids.length) return;
  const tix = (await db.select({ id: schema.tickets.id }).from(schema.tickets).where(inArray(schema.tickets.raisedBy, ids))).map((r) => r.id);
  if (tix.length) await db.delete(schema.ticketMessages).where(inArray(schema.ticketMessages.ticketId, tix));
  await db.delete(schema.tickets).where(inArray(schema.tickets.raisedBy, ids));
  await db.delete(schema.payments).where(inArray(schema.payments.userId, ids));
  const sessions = await db.select({ id: schema.studioSessions.id }).from(schema.studioSessions).where(like(schema.studioSessions.title, `${MARK}%`));
  await db.delete(schema.bookings).where(inArray(schema.bookings.userId, ids));
  if (sessions.length) {
    const sids = sessions.map((s) => s.id);
    await db.delete(schema.studioSessionOccurrences).where(inArray(schema.studioSessionOccurrences.sessionId, sids));
    await db.delete(schema.studioSessions).where(inArray(schema.studioSessions.id, sids));
  }
  await db.delete(schema.users).where(inArray(schema.users.id, ids));
}

beforeEach(async () => {
  await cleanup();
  const mk = async (n: string) =>
    (await db.insert(schema.users).values({ name: MARK, email: `${MARK}-${n}@example.test`, role: "user" }).returning({ id: schema.users.id, publicId: schema.users.publicId }))[0]!;
  a = await mk("a");
  b = await mk("b");
  const startsAt = new Date(Date.now() + 86_400_000);
  const [s] = await db.insert(schema.studioSessions).values({ title: `${MARK} class`, category: "kids", capacity: 10, pricing: TEST_PRICING, published: true }).returning({ id: schema.studioSessions.id });
  const [occ] = await db.insert(schema.studioSessionOccurrences).values({ sessionId: s!.id, occursOn: startsAt.toISOString().slice(0, 10), ...occurrenceWindow(startsAt) }).returning({ id: schema.studioSessionOccurrences.id });
  const [booking] = await db.insert(schema.bookings).values({ sessionId: s!.id, userId: a.id, occurrenceId: occ!.id, seats: 1, status: "pending", ...bookingWindow(startsAt) }).returning({ id: schema.bookings.id });
  const [pay] = await db.insert(schema.payments).values({ bookingId: booking!.id, userId: a.id, status: "awaiting_payment", method: "etransfer", amount: "20.00", currency: "CAD" }).returning({ publicId: schema.payments.publicId });
  paymentPublicId = pay!.publicId;
  const [t] = await db.insert(schema.tickets).values({ raisedBy: a.id, subject: `${MARK} subject`, category: "general" }).returning({ id: schema.tickets.id, publicId: schema.tickets.publicId });
  ticketPublicId = t!.publicId;
  await db.insert(schema.ticketMessages).values({ ticketId: t!.id, authorId: a.id, authorType: "customer", body: "private words" });
});
afterEach(cleanup);

describe("a family reaches only its own records by id", () => {
  it("/me/pay/$id: another family's payment id is notFound", async () => {
    signedIn = { id: b.publicId, role: "user" };
    expect(await refused(payPageData(paymentPublicId, b.publicId, undefined))).toBe(true);
  });
  it("/me/pay/$id: an unknown id is notFound", async () => {
    expect(await refused(payPageData("pay_nope", a.publicId, undefined))).toBe(true);
  });
  it("/me/pay/$id: the owner gets it, with only the fields the page draws", async () => {
    signedIn = { id: a.publicId, role: "user" };
    const data = await payPageData(paymentPublicId, a.publicId, undefined);
    expect(data).toMatchObject({ publicId: paymentPublicId, status: "awaiting_payment", currency: "CAD" });
    expect(Object.keys(data)).not.toContain("userId");
  });

  it("/me/support/$id: another family's ticket id is notFound", async () => {
    signedIn = { id: b.publicId, role: "user" };
    expect(await refused(ticketPageData(ticketPublicId))).toBe(true);
  });
  it("/me/support/$id: an unknown id is notFound", async () => {
    signedIn = { id: a.publicId, role: "user" };
    expect(await refused(ticketPageData("tkt_nope"))).toBe(true);
  });
  it("/me/support/$id: the owner reads it and the ticket carries no internal ids", async () => {
    signedIn = { id: a.publicId, role: "user" };
    const data = await ticketPageData(ticketPublicId);
    expect(data.messages.map((m) => m.body)).toEqual(["private words"]);
    expect(Object.keys(data.ticket).sort()).toEqual(["category", "createdAt", "publicId", "status", "subcategory", "subject"]);
  });
});
