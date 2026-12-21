import { beforeEach, describe, expect, it, vi } from "vitest";

const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (perm: Record<string, string[]>) => granted.has(Object.entries(perm)[0]!.join(":")) }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => null }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => "all" }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
vi.mock("@/lib/list/default-month", () => ({ withListDates: async (sp: object) => sp }));
vi.mock("@/lib/list/facet-options", () => ({ loadOwnerOptions: async () => [] }));
vi.mock("@/lib/runtime/env", () => ({ appOrigin: () => "https://app.test.invalid" }));

const row = { orderPublicId: "ord_1", status: "unpaid", walletCoins: 7771, totalSpent: "8881.00", planTotal: "50.00" };
const listRenewals = vi.fn(async () => ({ items: [row], total: 1 }));
vi.mock("@/lib/renewals/renewals.service", () => ({
  countRenewals: async () => ({ plans: 9, renewed: 1, renewedNotPaid: 6661, notRenewed: 2, lapsed: 3 }),
  listRenewals,
  listRenewedCustomers: async () => ({ items: [{ customerPublicId: "usr_1", totalSpent: "8882.00" }], total: 1 }),
  getCustomerRenewal: async (_v: unknown, id: string) =>
    id !== "usr_1"
      ? null
      : { customer: { publicId: "usr_1" }, reminders: [], emailBlock: null, walletCoins: 7772, totalSpent: "8883.00", plans: [{ orderPublicId: "ord_1", next: "unpaid", total: "50.00", unpaidPaymentPublicId: "pay_canary" }] },
}));

const data = await import("../renewals.page-data");
const { parseRenewalsFilter } = await import("../filters");
const f = (over: Record<string, string> = {}) => parseRenewalsFilter(over);
// "now" is a 13-digit clock reading; its digits can spell a canary, so the substring checks skip it.
const all = async () =>
  JSON.stringify([await data.renewalCounts(f()), await data.renewalPlanList(f(), 0, 25), await data.renewedCustomerList(f(), 0, 25), await data.renewalCustomerPageData("usr_1")]).replace(/"now":\d+/g, "");

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
});

describe("renewals data", () => {
  it("sends no coin balance, spend, unpaid figure or unpaid payment without the permissions", async () => {
    const out = await all();
    for (const gated of ["7771", "7772", "8881", "8882", "8883", "6661", "pay_canary", '"unpaid"']) expect(out).not.toContain(gated);
    expect(out).toContain("50.00");
  });

  it("shows coins with wallet:read, and the money figures with finance:read", async () => {
    granted.add("wallet:read");
    let out = await all();
    for (const seen of ["7771", "7772"]) expect(out).toContain(seen);
    for (const gated of ["8881", "8882", "8883", "6661", "pay_canary"]) expect(out).not.toContain(gated);
    granted.add("finance:read");
    out = await all();
    for (const seen of ["8881", "8882", "8883", "6661", "pay_canary", '"unpaid"']) expect(out).toContain(seen);
  });

  it("does not let a viewer without finance:read filter on unpaid", async () => {
    await data.renewalPlanList(f({ status: "unpaid" }), 0, 25);
    expect(listRenewals).toHaveBeenCalledWith("all", expect.objectContaining({ status: null }), expect.anything(), expect.anything(), expect.anything(), expect.anything());
  });

  it("has nothing for a customer who cannot be seen, and links renewals to this site", async () => {
    expect(await data.renewalCustomerPageData("usr_nope")).toBeNull();
    expect((await data.renewalCustomerPageData("usr_1"))?.renewUrl).toBe("https://app.test.invalid/me/renew");
  });
});
