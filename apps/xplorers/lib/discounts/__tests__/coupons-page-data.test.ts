import { beforeEach, describe, expect, it, vi } from "vitest";
import { isNotFound } from "@tanstack/react-router";

const state = vi.hoisted(() => ({ coupons: [] as unknown[], logs: [] as unknown[], canEdit: true }));

vi.mock("@/lib/services/app-settings.service", () => ({ getAppClock: async () => ({ timezone: "Asia/Singapore", currency: "SGD" }) }));
vi.mock("@/lib/discounts/can-edit", () => ({ canEditDiscounts: async () => state.canEdit }));
vi.mock("@/lib/services/discounts.service", () => ({
  couponsService: {
    listAll: async () => state.coupons,
    read: async (id: string) => {
      const row = (state.coupons as { publicId: string }[]).find((c) => c.publicId === id);
      if (!row) throw new Error("missing");
      return row;
    },
  },
}));
vi.mock("@/lib/services/payments.service", () => ({ paymentsService: { enabledRails: async () => [{ id: "etransfer", label: "eTransfer", secret: "no" }] } }));
vi.mock("@/lib/services/ledger.service", () => ({ ledgerService: { listRecent: async () => state.logs } }));

const { couponsPageData, editCouponPageData, newCouponPageData, discountLogsPageData } = await import("../coupons.page-data");

const coupon = {
  id: 7n,
  publicId: "cpn_1",
  createdBy: "usr_secret",
  updatedBy: "usr_secret",
  code: "SUMMER10",
  name: "Summer",
  percentOff: "10.00",
  amountOff: null,
  minSubtotal: null,
  maxRedemptions: 5,
  maxPerUser: 1,
  redemptionCount: 2,
  allowedPaymentMethods: ["etransfer"],
  startsAt: null,
  expiresAt: null,
  stackable: false,
  active: true,
};

beforeEach(() => {
  state.coupons = [coupon];
  state.logs = [];
  state.canEdit = true;
});

describe("coupons page data", () => {
  it("returns only what the coupons table renders", async () => {
    const out = await couponsPageData();
    const json = JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? "BIGINT" : v));
    expect(json).not.toContain("usr_secret");
    expect(json).not.toContain("BIGINT");
    expect(out.coupons[0]).toEqual({
      publicId: "cpn_1",
      code: "SUMMER10",
      name: "Summer",
      percentOff: "10.00",
      amountOff: null,
      maxRedemptions: 5,
      redemptionCount: 2,
      startsAt: null,
      expiresAt: null,
      active: true,
    });
  });

  it("returns only payment method ids and labels for the form", async () => {
    expect((await newCouponPageData()).methods).toEqual([{ id: "etransfer", label: "eTransfer" }]);
  });

  it("builds the edit form values and drops audit columns", async () => {
    const out = await editCouponPageData("cpn_1");
    expect(out.initial).toMatchObject({ code: "SUMMER10", valueKind: "percent", value: "10", maxRedemptions: "5", redemptionCount: 2 });
    expect(JSON.stringify(out)).not.toContain("usr_secret");
  });

  it("an unknown coupon is not found", async () => {
    const thrown = await editCouponPageData("cpn_x").then(() => null, (e: unknown) => e);
    expect(isNotFound(thrown)).toBe(true);
  });

  it("drops the ledger columns the log table does not show", async () => {
    state.logs = [{ publicId: "led_1", createdAt: 1, direction: "debit", type: "discount", amount: "5.00", currency: "SGD", memo: "SUMMER10", customerName: "A", customerEmail: "a@b.c" }];
    const { rows } = await discountLogsPageData();
    expect(Object.keys(rows[0]!).sort()).toEqual(["amount", "createdAt", "currency", "customerEmail", "customerName", "memo", "publicId"]);
  });
});
