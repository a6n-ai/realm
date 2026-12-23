import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as t from "../tickets.service.d1";
import type { TicketActor, TicketEffects } from "../tickets.service.d1";
import type { Visible } from "@/lib/tenant/org-scope";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let n = 0;
const user = async (role = "user", name = "Pat") => {
  const [u] = await h.db.insert(s.users).values({ email: `t${Date.now().toString(36)}${(n += 1)}@example.com`, name, role, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
  return u!;
};
const cust = (u: { id: string }): TicketActor => ({ id: u.id, isStaff: false });
const staff = (u: { id: string }, visible: Visible = "all"): TicketActor => ({ id: u.id, isStaff: true, canWrite: true, visible });
const input = { subject: " Late lunch ", category: "delivery" as const, subcategory: "late_delivery", body: " It never came " };
const msgs = (id: string) => h.db.select().from(s.ticketMessages).where(eq(s.ticketMessages.ticketId, id));
const outbox = async (key: string) => (await h.db.select({ k: s.relayOutbox.idempotencyKey }).from(s.relayOutbox)).filter((r) => r.k.startsWith(key));

describe("create", () => {
  it("saves the ticket and its opening message together, then runs the effects", async () => {
    const c = await user();
    const fx = { now: 1_000_000, defaultOrgId: async () => null, defaultOwner: vi.fn(async () => null), staffAlert: vi.fn(async () => {}), publishInbox: vi.fn(), lookOut: vi.fn(async () => {}) } satisfies TicketEffects;
    const { order } = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ userId: c.id } as never).where(eq(s.orders.id, order.id));
    const tk = await t.createTicket(h.db, cust(c), { ...input, orderId: order.id }, fx);
    expect(tk).toMatchObject({ subject: "Late lunch", status: "open", priority: "normal", raisedBy: c.id, orderId: order.id, organizationId: order.organizationId, createdAt: 1_000_000 });
    expect(await msgs(tk.id)).toMatchObject([{ authorType: "customer", body: "It never came", authorId: c.id }]);
    expect(fx.staffAlert).toHaveBeenCalledWith(expect.objectContaining({ event: "ticket_created", dedupeKey: `ticket_created:${tk.id}`, organizationId: order.organizationId }));
    expect(fx.lookOut).toHaveBeenCalledWith(order.id, "Late lunch");
    expect(fx.publishInbox).toHaveBeenCalledTimes(1);
  });

  it("refuses an empty subject or message, and a failing flag does not fail the request", async () => {
    const c = await user();
    await expect(t.createTicket(h.db, cust(c), { ...input, subject: "  " })).rejects.toThrow("Subject is required");
    await expect(t.createTicket(h.db, cust(c), { ...input, body: "" })).rejects.toThrow("Message is required");
    const onEffectError = vi.fn();
    const { order } = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ userId: c.id } as never).where(eq(s.orders.id, order.id));
    const tk = await t.createTicket(h.db, cust(c), { ...input, orderId: order.id }, { lookOut: async () => { throw new Error("boom"); }, onEffectError });
    expect(tk.id).toBeTruthy();
    expect(onEffectError).toHaveBeenCalledWith(expect.any(Error), "look out flag");
  });
});

describe("reply", () => {
  it("a staff reply claims an unowned ticket, queues the customer's email, and hands an in-progress ticket back", async () => {
    const c = await user(); const st = await user("admin", "Sam");
    const tk = await t.createTicket(h.db, cust(c), input);
    await t.changeStatus(h.db, staff(st), tk.id, "in_progress");
    await t.replyToTicket(h.db, staff(st), tk.id, " On it ", []);
    const after = await t.readTicket(h.db, tk.id);
    expect(after).toMatchObject({ currentOwner: st.id, status: "waiting_on_customer" });
    const thread = await t.listMessages(h.db, staff(st), tk.id);
    expect(thread.map((m) => [m.authorType, m.body])).toEqual([
      ["customer", "It never came"], ["system", "Status: Open → In progress"], ["system", "Assigned to Sam"], ["staff", "On it"],
    ]);
    const reply = thread.at(-1)!;
    expect(await outbox(`ticket_reply:${reply.id}`)).toHaveLength(1);
    // A second staff reply never moves the owner or adds an owner note.
    const other = await user("admin", "Lee");
    await t.replyToTicket(h.db, staff(other), tk.id, "More", []);
    expect((await t.readTicket(h.db, tk.id)).currentOwner).toBe(st.id);
    expect((await msgs(tk.id)).filter((m) => m.body.startsWith("Assigned"))).toHaveLength(1);
  });

  it("a customer reply alerts the owner, or the staff when nobody real owns it; customers hide system notes", async () => {
    const c = await user(); const st = await user("admin");
    const unowned = await t.createTicket(h.db, cust(c), input);
    const staffAlert = vi.fn(async (_a: t.StaffAlert) => {});
    await t.replyToTicket(h.db, cust(c), unowned.id, "Hello?", [], { staffAlert });
    expect(staffAlert.mock.calls[0]![0]).toMatchObject({ event: "ticket_reply", title: "Customer replied", organizationId: null });
    expect(staffAlert.mock.calls[0]![0]).not.toHaveProperty("recipientId");

    await t.assignTicket(h.db, staff(st), unowned.id, st.id, { assertReassign: async () => {} });
    await t.setPriority(h.db, staff(st), unowned.id, "high");
    await t.replyToTicket(h.db, cust(c), unowned.id, "Still waiting", [], { staffAlert });
    expect(staffAlert.mock.calls[1]![0]).toMatchObject({ recipientId: st.id });
    expect((await t.listMessages(h.db, cust(c), unowned.id)).map((m) => m.body)).toEqual(["It never came", "Hello?", "Still waiting"]);
    expect((await t.listMessages(h.db, staff(st), unowned.id)).length).toBeGreaterThan(3);
  });

  it("refuses an empty reply, someone else's ticket, a read-only staff member and a closed ticket", async () => {
    const c = await user(); const other = await user(); const st = await user("admin");
    const tk = await t.createTicket(h.db, cust(c), input);
    await expect(t.replyToTicket(h.db, cust(c), tk.id, "  ", [])).rejects.toThrow("Message is required");
    await expect(t.replyToTicket(h.db, cust(other), tk.id, "hi", [])).rejects.toThrow();
    await expect(t.replyToTicket(h.db, { id: st.id, isStaff: true, visible: "all" }, tk.id, "hi", [])).rejects.toThrow();
    await t.changeStatus(h.db, staff(st), tk.id, "closed");
    await expect(t.replyToTicket(h.db, cust(c), tk.id, "hi", [])).rejects.toThrow("This ticket is closed");
    await expect(t.replyToTicket(h.db, cust(c), "tkt_nope", "hi", [])).rejects.toThrow("Ticket not found");
  });

  it("a reply that loses a race with a close is refused and writes nothing", async () => {
    const c = await user(); const st = await user("admin");
    const tk = await t.createTicket(h.db, cust(c), input);
    const before = (await msgs(tk.id)).length;
    // The ticket is read open, then closed before the batch lands: simulate by closing inside the notice path's read.
    // `now` is read after the ticket and before the batch; the close is queued on the same connection ahead of the reads that follow it.
    const fx: TicketEffects = { get now() { void h.db.update(s.tickets).set({ status: "closed" } as never).where(eq(s.tickets.id, tk.id)).run(); return Date.now(); } };
    await expect(t.replyToTicket(h.db, staff(st), tk.id, "late", [], fx)).rejects.toThrow("closed");
    expect((await msgs(tk.id)).length).toBe(before);
    await h.db.update(s.tickets).set({ status: "open" } as never).where(eq(s.tickets.id, tk.id));
  });
});

describe("status, rating, priority, category, owner", () => {
  it("resolve stamps closedAt, notes the change, emails the customer once, and the customer can rate", async () => {
    const c = await user(); const st = await user("admin");
    const { order } = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ userId: c.id } as never).where(eq(s.orders.id, order.id));
    const clearLookOut = vi.fn(async () => {}); const lookOut = vi.fn(async () => {});
    const tk = await t.createTicket(h.db, cust(c), { ...input, orderId: order.id });
    await expect(t.rateTicket(h.db, cust(c), tk.id, 5)).rejects.toThrow("once it's completed");
    expect(await t.changeStatus(h.db, staff(st), tk.id, "resolved", { now: 5_000, clearLookOut, lookOut })).toEqual({ previous: "open" });
    expect(await t.changeStatus(h.db, staff(st), tk.id, "resolved")).toEqual({ previous: "resolved" });
    expect(await t.readTicket(h.db, tk.id)).toMatchObject({ status: "resolved", closedAt: 5_000 });
    expect(clearLookOut).toHaveBeenCalledWith(order.id);
    expect((await outbox(`ticket_resolved:${tk.id}:`))).toHaveLength(1);

    await expect(t.rateTicket(h.db, cust(c), tk.id, 9)).rejects.toThrow("1 to 5");
    await expect(t.rateTicket(h.db, staff(st), tk.id, 5)).rejects.toThrow("Only the customer");
    await t.rateTicket(h.db, cust(c), tk.id, 4, " ok ");
    await t.rateTicket(h.db, cust(c), tk.id, 5);
    expect(await t.readTicket(h.db, tk.id)).toMatchObject({ rating: 5, ratingNote: null });

    await t.changeStatus(h.db, staff(st), tk.id, "open", { now: 6_000, lookOut });
    expect(await t.readTicket(h.db, tk.id)).toMatchObject({ status: "open", closedAt: null });
    expect(lookOut).toHaveBeenCalledWith(order.id, "Late lunch");
    expect(await t.latestStaffReplies(h.db, c.id)).toEqual({});
  });

  it("priority, category and owner changes are noted once, and a no-op writes nothing", async () => {
    const c = await user(); const st = await user("admin", "Sam"); const st2 = await user("admin", "Lee");
    const tk = await t.createTicket(h.db, cust(c), input);
    await t.setPriority(h.db, staff(st), tk.id, "normal");
    await t.setPriority(h.db, staff(st), tk.id, "high");
    await t.setCategory(h.db, staff(st), tk.id, "billing", "refund");
    await expect(t.setCategory(h.db, staff(st), tk.id, "billing", "nope")).rejects.toThrow("valid category");
    const reassign = vi.fn(async () => {});
    await t.assignTicket(h.db, staff(st), tk.id, st.id, { assertReassign: reassign });
    expect(reassign).not.toHaveBeenCalled();
    await t.assignTicket(h.db, staff(st), tk.id, st2.id, { assertReassign: reassign });
    expect(reassign).toHaveBeenCalledTimes(1);
    expect((await t.readTicket(h.db, tk.id))).toMatchObject({ priority: "high", category: "billing", subcategory: "refund", currentOwner: st2.id });
    expect((await msgs(tk.id)).filter((m) => m.authorType === "system").map((m) => m.body).sort()).toEqual(
      ["Assigned to Sam", "Category: Delivery / Late delivery → Billing & Payment / Refund", "Priority: normal → high", "Reassigned from Sam to Lee"].sort());
    await expect(t.setPriority(h.db, cust(c), tk.id, "low")).rejects.toThrow();
  });

  it("a staff member outside the ticket's organizations sees it as not found", async () => {
    const c = await user(); const st = await user("admin");
    const { org } = await seedOrder(h.db, "active");
    const tk = await t.createTicket(h.db, cust(c), input, { defaultOrgId: async () => org.id });
    const elsewhere = staff(st, ["org_other"]);
    await expect(t.readTicketForStaff(h.db, elsewhere, tk.id)).rejects.toThrow("Ticket not found");
    await expect(t.changeStatus(h.db, elsewhere, tk.id, "closed")).rejects.toThrow("Ticket not found");
    await expect(t.readTicketForStaff(h.db, staff(st, []), tk.id)).rejects.toThrow("Ticket not found");
    expect((await t.readTicketForStaff(h.db, staff(st, [org.id]), tk.id)).id).toBe(tk.id);
  });

  it("a ticket cannot be raised on someone else's order", async () => {
    const c = await user(); const other = await user();
    const { order: theirs } = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ userId: other.id } as never).where(eq(s.orders.id, theirs.id));
    const lookOut = vi.fn(async () => {});
    await expect(t.createTicket(h.db, cust(c), { ...input, orderId: theirs.id }, { lookOut })).rejects.toThrow("Order not found");
    expect(lookOut).not.toHaveBeenCalled();
    expect(await h.db.select().from(s.tickets).where(eq(s.tickets.raisedBy, c.id))).toHaveLength(0);
  });
});

describe("reads", () => {
  it("lists a customer's chats, attachments on the opening message, replies badge, owners and counts", async () => {
    const c = await user(); const st = await user("admin", "Sam");
    const a = await t.createTicket(h.db, cust(c), input, { now: 100 });
    const b = await t.createTicket(h.db, cust(c), { ...input, subject: "Second" }, { now: 200 });
    expect((await t.listTicketsForCustomer(h.db, c.id)).map((r) => r.id)).toEqual([b.id, a.id]);
    expect(await t.listTicketsForCustomer(h.db, c.id, [])).toEqual([]);
    expect(await t.listTicketsForCustomer(h.db, c.id, "all")).toHaveLength(2);
    expect((await t.customerChats(h.db, c.id, "all")).map((r) => r.publicId)).toHaveLength(2);
    expect(await t.customerChats(h.db, c.id, [])).toEqual([]);

    await t.setOpeningAttachments(h.db, cust(c), a.id, [{ path: "p/1.png", name: "1.png" }]);
    expect((await msgs(a.id))[0]!.attachments).toEqual([{ path: "p/1.png", name: "1.png" }]);

    const now = Date.now();
    await t.replyToTicket(h.db, staff(st), a.id, "Hi", [], { now });
    expect(await t.latestStaffReplies(h.db, c.id, now + 1000)).toEqual({ [a.id]: now });
    expect(await t.listQueueOwners(h.db, "all")).toEqual(expect.arrayContaining([{ publicId: st.id, name: "Sam" }]));
    expect((await t.statusCounts(h.db, {}, "all")).find((r) => r.status === "open")!.n).toBeGreaterThan(0);
    expect(await t.statusCounts(h.db, { from: now + 10_000 }, "all")).toEqual([]);

    const { order } = await seedOrder(h.db, "active");
    await h.db.update(s.orders).set({ userId: c.id } as never).where(eq(s.orders.id, order.id));
    expect(await t.customerOrder(h.db, { raisedBy: c.id, orderId: order.id }, "all")).toMatchObject({ publicId: order.id });
    expect(await t.customerOrder(h.db, { raisedBy: c.id, orderId: null }, "all")).toMatchObject({ publicId: order.id });
  });

  it("pages the queue with search, owner and overdue filters over the same rows", async () => {
    const c = await user(); const st = await user("admin", "Sam");
    const old = await t.createTicket(h.db, cust(c), { ...input, subject: "Zebra stale" }, { now: 1_000 });
    const fresh = await t.createTicket(h.db, cust(c), { ...input, subject: "Zebra fresh" }, { now: 2_000_000_000_000 });
    const now = 2_000_000_100_000;
    await t.assignTicket(h.db, staff(st), fresh.id, st.id, { now, assertReassign: async () => {} });
    const page = (o: Partial<Parameters<typeof t.listQueuePage>[2]> = {}) => t.listQueuePage(h.db, undefined, { page: { page: 0, size: 10 }, visible: "all", q: "zebra", ...o }, now);
    const all = await page();
    expect(all.total).toBe(2);
    expect(all.items.map((r) => r.publicId)).toEqual([fresh.id, old.id]);
    expect(all.overdueCount).toBe(1);
    expect(all.items.find((r) => r.publicId === old.id)!.overdue).toBe(true);
    const overdue = await page({ overdue: true });
    expect([overdue.total, overdue.items[0]!.publicId]).toEqual([1, old.id]);
    expect((await page({ ownerId: st.id })).items.map((r) => r.ownerName)).toEqual(["Sam"]);
    expect((await page({ page: { page: 1, size: 1 } })).items.map((r) => r.publicId)).toEqual([old.id]);
    expect((await page({ q: c.email! })).total).toBe(2);
    expect((await page({ visible: [] })).total).toBe(0);
    expect((await t.listForQueue(h.db, { column: "subject", dir: "asc" }, { visible: "all" })).length).toBeGreaterThanOrEqual(2);
  });
});
