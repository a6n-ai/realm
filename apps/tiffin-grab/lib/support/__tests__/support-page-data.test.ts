// @vitest-db
import { afterAll, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { notificationOutbox, ticketMessages, tickets, users } from "@/db/schema";

const session: { user: { id: string; role: string } | null } = { user: null };
vi.mock("@/lib/auth/guards", () => ({ can: async () => true }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => (session.user ? session : null) }));
const getCustomerDashboard = vi.fn(async () => ({ orders: [{ publicId: "ord_mine", deploymentId: "D-1", planName: "Veg", mealSizeName: "Regular" }] }));
vi.mock("@/lib/services/customers.service", () => ({ getCustomerDashboard }));

const { ticketsService } = await import("../tickets.service");
const { supportListData, supportOrderOptions, supportThreadData } = await import("../support.page-data");

const seeded: bigint[] = [];
const made: bigint[] = [];

async function customer(name: string) {
  const [u] = await db.insert(users).values({ email: `u${Math.random().toString(36).slice(2)}@test.invalid`, name, role: "user" }).returning({ id: users.id, publicId: users.publicId });
  seeded.push(u!.id);
  return u!;
}
const actAs = (u: { publicId: string }) => void (session.user = { id: u.publicId, role: "user" });

async function ticketOf(u: { id: bigint; publicId: string }) {
  actAs(u);
  const ticket = await ticketsService.create({ subject: "Missing roti", category: "general", subcategory: "something_else", body: "Hi" });
  made.push(ticket.id);
  for (const body of ["Assigned to Alice Staff", "Status: In progress"]) {
    await db.insert(ticketMessages).values({ ticketId: ticket.id, authorId: u.id, authorType: "system", body });
  }
  return ticket;
}

afterAll(async () => {
  if (made.length) {
    await db.delete(ticketMessages).where(inArray(ticketMessages.ticketId, made));
    await db.delete(tickets).where(inArray(tickets.id, made));
  }
  if (seeded.length) {
    await db.delete(notificationOutbox).where(inArray(notificationOutbox.recipientId, seeded));
    await db.delete(users).where(inArray(users.id, seeded));
  }
});

describe("supportThreadData", () => {
  it("is nothing for another customer's ticket, or an unknown one", async () => {
    const owner = await customer("Owner");
    const ticket = await ticketOf(owner);
    actAs(await customer("Other"));
    expect(await supportThreadData(ticket.publicId)).toBeNull();
    expect(await supportThreadData("tkt_nope")).toBeNull();
  });

  it("sends the owner no internal ids, priority, owner or staff notes", async () => {
    const owner = await customer("Owner Two");
    const ticket = await ticketOf(owner);
    actAs(owner);
    const data = (await supportThreadData(ticket.publicId))!;
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(Object.keys(data.ticket).sort()).toEqual(["category", "createdAt", "publicId", "rating", "ratingNote", "status", "subcategory", "subject"]);
    for (const m of data.messages) expect(Object.keys(m).sort()).toEqual(["attachments", "authorType", "body", "createdAt", "publicId"]);
    expect(data.messages.map((m) => m.body)).toEqual(["Hi", "Status: In progress"]);
  });
});

describe("supportListData", () => {
  it("lists only the given customer's tickets, with only what the list draws", async () => {
    const owner = await customer("Owner Three");
    const mine = await ticketOf(owner);
    await ticketOf(await customer("Stranger"));
    const { tickets: rows } = await supportListData(owner.id);
    expect(rows.map((t) => t.publicId)).toEqual([mine.publicId]);
    expect(Object.keys(rows[0]!).sort()).toEqual(["category", "createdAt", "publicId", "status", "subject"]);
  });
});

describe("supportOrderOptions", () => {
  it("preselects only an order of the session user, and titles it from a real date", async () => {
    expect(await supportOrderOptions("usr_me", { orderId: "ord_mine", date: "2026-12-07" })).toMatchObject({ defaultOrderId: "ord_mine", defaultSubject: expect.stringContaining("Delivery on ") });
    expect(getCustomerDashboard).toHaveBeenLastCalledWith("usr_me");
    const foreign = await supportOrderOptions("usr_me", { orderId: "ord_theirs", date: "2026-12-07" });
    expect(foreign.defaultOrderId).toBeUndefined();
    expect(foreign.defaultSubject).toBeUndefined();
    expect((await supportOrderOptions("usr_me", { orderId: "ord_mine", date: "soon" })).defaultSubject).toBeUndefined();
  });
});
