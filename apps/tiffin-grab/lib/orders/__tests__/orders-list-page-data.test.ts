// @vitest-db
import { beforeEach, describe, expect, it, vi } from "vitest";

const ALL = ["order:read", "order:manage", "finance:read", "analytics:read"];
const grants = new Set<string>();
const without = (...missing: string[]) => {
  grants.clear();
  for (const g of ALL) if (!missing.includes(g)) grants.add(g);
};
vi.mock("@/lib/auth/guards", () => ({ can: async (p: Record<string, string[]>) => Object.entries(p).every(([r, actions]) => actions.every((a) => grants.has(`${r}:${a}`))) }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "usr_me" } }) }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => "all" }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto", currency: "CAD", defaultCountry: "CA" }) }));
vi.mock("@/lib/list/default-month", () => ({ withListDates: async (sp: object) => sp, withDefaultMonth: async (sp: object) => ({ from: "1", to: "2", ...sp }) }));
vi.mock("@/lib/list/facet-options", () => ({ loadOwnerOptions: async () => [], loadOrderFilterOptions: async () => ({ planOptions: [], sizeOptions: [], zoneOptions: [], orgOptions: [{ value: 5n, label: "TG" }], frequencyOptions: [] }) }));
vi.mock("@/lib/inquiries/lead-sources.service", () => ({ listActiveLeadSources: async () => [] }));
vi.mock("@/lib/catalog/load", () => ({ loadCatalogSnapshot: async () => ({}) }));
vi.mock("@/app/(dashboard)/dashboard/_order/order-form-catalog", () => ({ orderFormCatalog: () => ({}) }));
vi.mock("@/lib/menu/dish-categories.service", () => ({ dishCategoriesService: { enabledCategories: async () => [], planKeysByCategoryKey: async () => new Map() } }));

const row = { publicId: "ord_1", paymentStatus: "pending_verification", total: "80.00", status: "active" };
const listOrdersPage = vi.fn(async (..._a: unknown[]) => ({ items: [row], total: 1, page: 0, size: 25 }));
const countMigratedWaiting = vi.fn(async () => 4);
vi.mock("@/lib/orders/orders.service", () => ({ listOrdersPage, countMigratedWaiting }));
const planCostsForOrders = vi.fn(async () => ({ ord_1: 12 }));
vi.mock("@/lib/pricing/meal-cost", () => ({ planCostsForOrders }));
const countPaymentReviewOrders = vi.fn(async () => 7);
vi.mock("@/lib/orders/queries", () => ({ countPaymentReviewOrders, countFreeTiffinOrders: async () => 0 }));
vi.mock("@/lib/orders/look-out", () => ({ countLookOutOrders: async () => 1 }));
const getPaymentReviewStats = vi.fn(async () => ({ owed: 555, needsReview: 1, overdue: 0 }));
const getLookOutStats = vi.fn(async (..._a: unknown[]) => ({ flagged: 2, running: 1, unpaid: 1, inRange: 1 }));
vi.mock("@/lib/orders/orders-stats.service", () => ({
  getPaymentReviewStats,
  getOrdersOverview: async () => ({ newOrders: { count: 2, returning: 1, prevCount: 1 }, startingSoon: { count: 3, unpaid: 2, waitlisted: 0 }, running: { count: 1, trials: 0 }, renewals: { renewed: 1, ended: 2 }, cancelled: { count: 0, prevCount: 0 } }),
  getLookOutStats,
  getFreeTiffinStats: async () => ({ delivered: 0, toDeliver: 0 }),
}));
const orderQueueCount = vi.fn(async (..._a: unknown[]) => 0);
vi.mock("@/lib/orders/next-order.service", () => ({ nextOrder: async () => null, upNextOrders: async () => [], orderQueueCount }));
const listMissedDeliveries = vi.fn(async () => []);
vi.mock("@/lib/deliveries/missed-deliveries.service", () => ({ listMissedDeliveries, countMissedDeliveries: async () => 0 }));

const { ordersPageData } = await import("../orders-list.page-data");

beforeEach(() => {
  vi.clearAllMocks();
  without();
});

describe("orders page data", () => {
  it("shows a viewer with every permission the costs, the payment tab and the start button", async () => {
    const page = await ordersPageData({});
    expect(page.list).toMatchObject({ kind: "list", costs: { ord_1: 12 } });
    expect(page.counts).toMatchObject({ showPayment: true, paymentReviewCount: 7 });
    expect(page.migratedWaiting).toBe(4);
    // A bigint (the franchise id behind its filter option) would make this throw.
    expect(() => JSON.stringify(page)).not.toThrow();
  });

  it("refuses the payment view without finance:read, and queries nothing for it", async () => {
    without("finance:read");
    const page = await ordersPageData({ view: "payment" });
    expect(page.list).toEqual({ kind: "refused" });
    expect(page.stats).toEqual({ kind: "refused" });
    expect(page.counts).toMatchObject({ showPayment: false, paymentReviewCount: 0 });
    for (const query of [listOrdersPage, countPaymentReviewOrders, getPaymentReviewStats]) expect(query).not.toHaveBeenCalled();
  });

  it("without finance:read sends no payment status, unpaid count or payment queue", async () => {
    without("finance:read");
    const page = await ordersPageData({});
    expect(page.list).toMatchObject({ rows: [{ publicId: "ord_1", paymentStatus: null, total: "80.00" }] });
    expect(JSON.stringify(page.stats)).not.toMatch(/unpaid/i);
    expect(JSON.stringify((await ordersPageData({ view: "lookout" })).stats)).not.toMatch(/unpaid/i);
    expect(orderQueueCount.mock.calls[0]![0]).toMatchObject({ hidePayments: true });
    expect(listOrdersPage.mock.calls[0]![4]).toMatchObject({ hidePayments: true });
    expect(getLookOutStats.mock.calls[0]![2]).toMatchObject({ hidePayments: true });
    expect(page.next).toMatchObject({ attentionHref: "/dashboard/orders?view=lookout", attentionLabel: "Look out for" });
  });

  it("with finance:read keeps them", async () => {
    const page = await ordersPageData({});
    expect(page.list).toMatchObject({ rows: [{ paymentStatus: "pending_verification" }] });
    expect(JSON.stringify(page.stats)).toContain("2 unpaid");
    expect(orderQueueCount.mock.calls[0]![0]).toMatchObject({ hidePayments: false });
    expect(listOrdersPage.mock.calls[0]![4]).toMatchObject({ hidePayments: false });
    expect(page.next).toMatchObject({ attentionHref: "/dashboard/orders?view=payment", attentionLabel: "Waiting on payment" });
  });

  it("computes plan costs only with analytics:read", async () => {
    without("analytics:read");
    expect((await ordersPageData({})).list).toMatchObject({ costs: null });
    expect(planCostsForOrders).not.toHaveBeenCalled();
  });

  it("offers the start-migrated button and missed-day controls only with order:manage", async () => {
    without("order:manage");
    expect((await ordersPageData({})).migratedWaiting).toBe(0);
    expect(countMigratedWaiting).not.toHaveBeenCalled();
    expect((await ordersPageData({ view: "missed" })).list).toMatchObject({ kind: "missed", isAdmin: false });
  });
});
