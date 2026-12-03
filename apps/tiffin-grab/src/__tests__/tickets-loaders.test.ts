import { NotFoundError } from "@foundry/commons";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (perm: Record<string, string[]>) => granted.has(Object.keys(perm)[0]!) }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => ["org_1"] }));
vi.mock("../lib/guarded", () => ({ guard: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
vi.mock("@/lib/staff/reassign", () => ({ canReassign: async () => false }));
vi.mock("@/lib/staff/assignable-staff", () => ({ listAssignableStaff: vi.fn(async () => []) }));
vi.mock("@/lib/support/ticket-attachments", () => ({ withAttachmentViews: async (rows: unknown[]) => rows }));
const getSupportHours = vi.fn(async () => ({ days: [], note: "hours-canary" }));
vi.mock("@/lib/support/support-hours-settings", () => ({ getSupportHours }));

const selected = vi.fn();
vi.mock("@/db/client", () => ({
  db: {
    select: (fields: Record<string, unknown>) => {
      selected(Object.keys(fields));
      const rows = "email" in fields ? [{ publicId: "usr_c", name: "Cus", email: "email-canary@test.invalid", phone: null, addressLine: null, city: null, postalCode: null }] : [];
      const chain = { from: () => chain, where: () => chain, limit: () => chain, then: (done: (v: unknown) => unknown) => Promise.resolve(rows).then(done) };
      return chain;
    },
  },
}));
const customerOrder = vi.fn(async () => ({ publicId: "ord_canary", deploymentId: "D-1", status: "active", startDate: "2026-12-14", mealSize: "Regular", plan: "Indian" }));
const ticket = { publicId: "tkt_1", subject: "Late", status: "open", priority: "normal", category: "general", subcategory: null, rating: null, ratingNote: null, raisedBy: 7n, orderId: 9n, currentOwner: null };
vi.mock("@/lib/support/tickets.service", () => ({
  ticketsService: {
    readForStaff: async (id: string) => {
      if (id !== "tkt_1") throw new NotFoundError("Ticket not found");
      return ticket;
    },
    listMessages: async () => [{ id: 11n, publicId: "tms_1", ticketId: 1n, authorId: 7n, authorType: "customer", body: "Where is it", createdAt: 1, attachments: [] }],
    customerChats: async () => [{ publicId: "tkt_1", subject: "Late", status: "open", updatedAt: 1 }],
    customerOrder,
    statusCounts: async () => [{ status: "open", n: 2 }],
    listQueuePage: async () => ({ items: [], total: 0, overdueCount: 1 }),
    listQueueOwners: async () => [],
  },
}));

const fns = await import("../lib/tickets.fns");
const run = (fn: unknown, data: unknown) => (fn as (args: { data: unknown }) => Promise<Record<string, unknown>>)({ data });
// Throws on a bigint, as the wire would: no internal id may be in the answer.
const wire = (value: unknown) => JSON.stringify(value);

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
});

describe("ticket queue loader", () => {
  it("reads support hours only for someone who may change settings", async () => {
    expect(wire(await run(fns.loadTicketQueue, {}))).not.toContain("hours-canary");
    expect(getSupportHours).not.toHaveBeenCalled();
    granted.add("settings");
    expect(wire(await run(fns.loadTicketQueue, {}))).toContain("hours-canary");
  });
});

describe("ticket loader", () => {
  it("leaves the customer's contact and orders unread without those permissions", async () => {
    const out = wire(await run(fns.loadTicket, "tkt_1"));
    expect(out).toContain("Where is it");
    expect(out).not.toContain("email-canary");
    expect(out).not.toContain("ord_canary");
    expect(selected).not.toHaveBeenCalledWith(expect.arrayContaining(["email"]));
    expect(customerOrder).not.toHaveBeenCalled();
  });
  it("gives them to a viewer who holds both", async () => {
    granted.add("customer").add("order");
    const out = wire(await run(fns.loadTicket, "tkt_1"));
    expect(out).toContain("email-canary");
    expect(out).toContain("ord_canary");
    expect(customerOrder).toHaveBeenCalledWith(ticket, ["org_1"]);
  });
  it("answers not found for a ticket the viewer cannot read", async () => {
    await expect(run(fns.loadTicket, "tkt_nope")).rejects.toThrow("NOT_FOUND");
  });
});
