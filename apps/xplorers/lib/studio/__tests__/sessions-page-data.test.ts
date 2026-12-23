import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ role: "admin", occurrences: [] as unknown[], options: [] as unknown[], row: null as unknown, bookings: [] as unknown[], payments: [] as unknown[], paymentCalls: 0 }));

vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "u1", role: state.role } }) }));
vi.mock("@/lib/services/studio-sessions.service", () => ({
  studioSessionsService: {
    timezone: async () => "Asia/Singapore",
    listRange: async () => state.occurrences,
    listClassOptions: async () => state.options,
    querySessions: async () => ({ items: state.occurrences, total: state.occurrences.length }),
    readOccurrence: async () => {
      if (!state.row) throw new Error("missing");
      return state.row;
    },
    readPricing: async () => ({ prices: { secret: 1 }, inherited: {}, pricing: "single", cancelled: false }),
  },
}));
vi.mock("@/lib/services/bookings.service", () => ({ bookingsService: { listForOccurrence: async () => state.bookings } }));
vi.mock("@/lib/services/payments.service", () => ({ paymentsService: { listForOccurrence: async () => { state.paymentCalls++; return state.payments; } } }));

const { sessionsPageData, newSessionPageData, sessionDetailPageData } = await import("../sessions.page-data");

const occurrence = {
  publicId: "occ_1",
  classPublicId: "stn_1",
  title: "Robotics",
  category: "stem",
  occursOn: "2026-12-12",
  startsAt: new Date("2026-12-12T02:00:00Z"),
  endsAt: new Date("2026-12-12T03:00:00Z"),
  capacity: 12,
  remaining: 4,
  published: true,
  location: "Hall",
  archived: false,
  color: "blue",
  status: "scheduled",
};

beforeEach(() => {
  state.role = "admin";
  state.occurrences = [occurrence];
  state.options = [{ publicId: "stn_1", title: "Robotics", capacity: 12, scheduleLine: null, createdBy: "usr_secret" }];
  state.row = occurrence;
  state.bookings = [];
  state.payments = [];
  state.paymentCalls = 0;
});

describe("sessions page data", () => {
  it("calendar view returns calendar sessions and the viewer's rights", async () => {
    const out = await sessionsPageData({});
    expect(out.view).toBe("calendar");
    if (out.view !== "calendar") return;
    expect(out).toMatchObject({ canCreate: true, calendarView: "month", timeZone: "Asia/Singapore" });
    expect(out.sessions[0]).toMatchObject({ publicId: "occ_1", title: "Robotics" });
  });

  it("list view returns only what the sessions table renders; canWrite false for a member", async () => {
    state.role = "member";
    const out = await sessionsPageData({ view: "list" });
    expect(out.view).toBe("list");
    if (out.view !== "list") return;
    expect(out.canWrite).toBe(false);
    expect(out.canCreate).toBe(false);
    expect(Object.keys(out.rows[0]!).sort()).toEqual(
      ["capacity", "category", "classPublicId", "occursOn", "publicId", "published", "remaining", "timeLabel", "title"],
    );
  });

  it("new session page: class options reduced to what the form renders", async () => {
    const out = await newSessionPageData({ class: "stn_1", date: "2026-12-12" });
    expect(out).toEqual({ defaultClassId: "stn_1", defaultDate: "2026-12-12", classes: [{ publicId: "stn_1", title: "Robotics", capacity: 12, timeLabel: "" }] });
  });

  it("detail: a viewer without studioSession:update gets no price tables", async () => {
    state.role = "member";
    const out = await sessionDetailPageData("occ_1");
    expect(out.edit).toBeNull();
    expect(JSON.stringify(out)).not.toContain("secret");
    state.role = "admin";
    const admin = await sessionDetailPageData("occ_1");
    expect(admin.edit).toMatchObject({ publicId: "occ_1", prices: { secret: 1 } });
  });

  it("detail: bookings and payments carry only rendered fields; cancel needs booking:cancel", async () => {
    state.bookings = [{ publicId: "bkg_1", seats: 2, status: "confirmed", family: "Tan", children: ["Mia"], paymentStatus: "paid", userId: 5n }];
    state.payments = [
      { publicId: "pay_1", currency: "SGD", amount: "40.00", method: "etransfer", status: "pending_review", bookingPublicId: "bkg_1", seats: 2, pricing: { discountTotal: 5, adjustments: [{ code: "XP", name: "x", secret: "s" }] }, proofKey: "k", id: 3n },
    ];
    state.role = "member";
    let out = await sessionDetailPageData("occ_1");
    expect(out.canCancel).toBe(false);
    expect(out.canWrite).toBe(false);
    const json = JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? "BIGINT" : v));
    expect(json).not.toContain("BIGINT");
    expect(json).not.toContain("proofKey");
    expect(out.bookings[0]).toEqual({ publicId: "bkg_1", family: "Tan", children: ["Mia"], seats: 2, status: "confirmed", paymentStatus: "paid" });
    state.role = "admin";
    out = await sessionDetailPageData("occ_1");
    expect(out.canCancel).toBe(true);
    expect(out.payments[0]).toEqual({
      publicId: "pay_1", currency: "SGD", amount: "40.00", method: "etransfer", status: "pending_review", bookingPublicId: "bkg_1", seats: 2, discountLabel: "XP", discountTotal: "5.00",
    });
  });

  it("detail: payments are admin-only; a member with studioSession:read gets none and the query is not run", async () => {
    state.payments = [{ publicId: "pay_1", currency: "SGD", amount: "40.00", method: "etransfer", status: "paid", bookingPublicId: "bkg_1", seats: 2, pricing: null }];
    state.role = "member";
    const member = await sessionDetailPageData("occ_1");
    expect(member.payments).toEqual([]);
    expect(state.paymentCalls).toBe(0);
    expect(JSON.stringify(member)).not.toContain("40.00");
    state.role = "admin";
    const admin = await sessionDetailPageData("occ_1");
    expect(admin.payments).toHaveLength(1);
    expect(state.paymentCalls).toBe(1);
  });

  it("detail: a class id redirects to the class page; unknown or archived is not found", async () => {
    await expect(sessionDetailPageData("stn_1")).rejects.toMatchObject({ options: { href: "/dashboard/classes/stn_1" } });
    state.row = null;
    await expect(sessionDetailPageData("occ_x")).rejects.toMatchObject({ isNotFound: true });
    state.row = { ...occurrence, archived: true };
    await expect(sessionDetailPageData("occ_1")).rejects.toMatchObject({ isNotFound: true });
  });
});
