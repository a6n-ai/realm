import { beforeEach, describe, expect, it, vi } from "vitest";
import { isNotFound } from "@tanstack/react-router";
import { AuthError, ForbiddenError, NotFoundError } from "@foundry/commons";

const state = vi.hoisted(() => ({ list: [] as unknown[], failRead: null as Error | null }));

vi.mock("@/lib/services/app-settings.service", () => ({ getAppClock: async () => ({ timezone: "Asia/Singapore", currency: "SGD" }) }));
vi.mock("@/lib/services/bookings.service", () => ({ bookingsService: {} }));
vi.mock("@/lib/services/ticket-attachments", () => ({ attachmentHref: async (a: { path: string }) => `/f/${a.path}` }));
vi.mock("@/lib/services/tickets.service", () => ({
  ticketsService: {
    listForStaff: async () => state.list,
    assertReadable: async () => {
      if (state.failRead) throw state.failRead;
    },
    read: async () => ({ id: 5n, raisedBy: 9n, publicId: "tkt_1", subject: "Help", status: "open", category: "booking", subcategory: null, createdAt: 1, priority: "high" }),
    listMessages: async () => [
      { id: 1n, publicId: "msg_1", authorId: 9n, authorType: "customer", body: "Hi", createdAt: 2, attachments: [{ path: "a.png", thumbUrl: "t.png", name: "a" }] },
    ],
  },
}));

const { ticketsListPageData } = await import("../tickets.page-data");
const { ticketPageData } = await import("@/lib/customer/support.page-data");

beforeEach(() => {
  state.list = [];
  state.failRead = null;
});

describe("staff tickets list page data", () => {
  it("rows carry only what the list renders", async () => {
    state.list = [{ publicId: "tkt_1", subject: "Help", category: "booking", status: "open", priority: "high", createdAt: 1, updatedAt: 2, customerName: "Ann", customerEmail: "a@x.io" }];
    const out = await ticketsListPageData();
    expect(Object.keys(out.rows[0]!).sort()).toEqual(["category", "customerEmail", "customerName", "publicId", "status", "subject", "updatedAt"]);
  });
});

describe("ticket detail page data", () => {
  it("drops author ids, priority and internal ids from the ticket and messages", async () => {
    const out = await ticketPageData("tkt_1");
    expect(Object.keys(out.ticket).sort()).toEqual(["category", "createdAt", "publicId", "status", "subcategory", "subject"]);
    expect(Object.keys(out.messages[0]!).sort()).toEqual(["attachments", "authorType", "body", "createdAt", "publicId"]);
    expect(JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? "BIGINT" : v))).not.toContain("BIGINT");
  });

  it.each([new NotFoundError("x"), new ForbiddenError(), new AuthError()])("%s is not found, with nothing read", async (err) => {
    state.failRead = err;
    const thrown = await ticketPageData("tkt_1").then(() => null, (e: unknown) => e);
    expect(isNotFound(thrown)).toBe(true);
  });

  it("any other failure surfaces", async () => {
    state.failRead = new Error("db down");
    await expect(ticketPageData("tkt_1")).rejects.toThrow("db down");
  });
});
