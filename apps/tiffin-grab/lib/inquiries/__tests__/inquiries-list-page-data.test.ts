// @vitest-db
import { beforeEach, describe, expect, it, vi } from "vitest";

const ALL = ["order:read", "wallet:read", "finance:read", "inquiry:export"];
const grants = new Set<string>();
const without = (...missing: string[]) => {
  grants.clear();
  for (const g of ALL) if (!missing.includes(g)) grants.add(g);
};
vi.mock("@/lib/auth/guards", () => ({ can: async (p: Record<string, string[]>) => Object.entries(p).every(([r, actions]) => actions.every((a) => grants.has(`${r}:${a}`))) }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ user: { id: "usr_me" } }) }));
vi.mock("@/lib/auth/visible-orgs", () => ({ resolveSessionVisibleOrgIds: async () => "all" }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto", defaultCountry: "CA", currency: "CAD" }) }));
vi.mock("@/lib/list/facet-options", () => ({ loadOwnerOptions: async () => [{ value: "usr_me", label: "Me too" }], loadSourceOptions: async () => ({ sources: [], subsources: [] }) }));
vi.mock("@/lib/list/default-month", () => ({ withListDates: async (sp: object) => sp, withDefaultMonth: async (sp: object) => sp, epochBoundsWhere: () => undefined }));
vi.mock("@/lib/inquiries/lead-sources.service", () => ({ listActiveLeadSources: async () => [] }));
vi.mock("@/lib/catalog/load", () => ({ loadCatalogSnapshot: async () => ({ plans: [], mealSizes: [], frequencies: [] }) }));
vi.mock("@/lib/staff/reassign", () => ({ canReassign: async () => false }));
const listAssignableStaff = vi.fn(async () => []);
vi.mock("@/lib/staff/assignable-staff", () => ({ listAssignableStaff }));
vi.mock("@/db/client", () => {
  const chain = { from: () => chain, where: () => chain, orderBy: async () => [], then: (done: (rows: never[]) => unknown) => done([]) };
  return { db: { select: () => chain, selectDistinct: () => chain } };
});

const recommendedLeads = vi.fn(async (..._a: unknown[]) => ({ publicIds: [] as string[], total: 0 }));
const listForPipeline = vi.fn(async () => ({ items: [], total: 0, page: 0, size: 25 }));
const groupCounts = vi.fn(async () => ({ lead: 3, followUp: 1, took: 1, lost: 0 }));
vi.mock("@/lib/inquiries/inquiries.service", () => ({
  inquiryBucketWhere: () => undefined,
  inquiriesService: { recommendedLeads, listForPipeline, groupCounts, queueCounts: async () => ({ due: 1, overdue: 0, upcoming: 0, open: 1, closed: 0, quick: 0 }) },
}));
const renewal = { orderPublicId: "ord_1", customerPublicId: "usr_1", customerName: "Ravi", status: "unpaid", walletCoins: 4321, totalSpent: "987.65" };
const listRenewals = vi.fn(async () => ({ items: [renewal], total: 1 }));
const countTrackQueues = vi.fn(async () => ({ renew: 1, due: 0, overdue: 0, upcoming: 0, open: 1, closed: 0 }));
vi.mock("@/lib/renewals/renewals.service", () => ({ listRenewals, countTrackQueues, countRenewals: vi.fn(), getCustomerRenewal: vi.fn(), listRenewedCustomers: vi.fn() }));
const recommendedRenewals = vi.fn(async (..._a: unknown[]) => ({ rows: [{ ...renewal, reason: "due" }], total: 1 }));
vi.mock("@/lib/renewals/next-renewal.service", () => ({ recommendedRenewals }));

const { inquiriesPageData } = await import("../inquiries-list.page-data");

beforeEach(() => {
  vi.clearAllMocks();
  without();
});

describe("inquiries page data", () => {
  it("without order:read queries no renewal and shows the leads view", async () => {
    without("order:read");
    const page = await inquiriesPageData({ view: "renewals" });
    expect(page.canRenewals).toBe(false);
    expect(page.renewals).toBeNull();
    expect(page.nextRenewals).toBeNull();
    expect(page.leads).not.toBeNull();
    expect(page.nextLeads).not.toBeNull();
    for (const query of [listRenewals, countTrackQueues, recommendedRenewals]) expect(query).not.toHaveBeenCalled();
  });

  it("the renewals queues carry no coins or spend without wallet:read and finance:read", async () => {
    without("wallet:read", "finance:read");
    const page = await inquiriesPageData({ view: "renewals" });
    const text = JSON.stringify(page);
    for (const secret of ["4321", "987.65", '"unpaid"']) expect(text).not.toContain(secret);
    expect(page.renewals!.rows[0]).toMatchObject({ walletCoins: null, totalSpent: null, status: "renewed" });
    expect(page.nextRenewals!.rows[0]).toMatchObject({ walletCoins: null, totalSpent: null, status: "renewed" });
    expect(page.leads).toBeNull();
    expect(listForPipeline).not.toHaveBeenCalled();
  });

  it("keeps them for a viewer who may read both", async () => {
    const page = await inquiriesPageData({ view: "renewals" });
    expect(page.renewals!.rows[0]).toMatchObject({ walletCoins: 4321, totalSpent: "987.65", status: "unpaid" });
  });

  it("a failing recommendation leaves the rest of the page", async () => {
    recommendedLeads.mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    const page = await inquiriesPageData({ owner: "me" });
    expect(page.nextLeads).toMatchObject({ leads: [], toAct: 0, error: expect.stringContaining("leads") });
    expect(page.leads!.counts.due).toBe(1);
    expect(page.stats.map((s) => [s.key, s.value])).toEqual([["total", 5], ["lead", 3], ["follow_up", 1], ["took", 1], ["lost", 0]]);
  });

  it("asks each recommendation for the one row of cards the grid shows", async () => {
    await inquiriesPageData({});
    expect(recommendedLeads.mock.calls[0]!.at(-1)).toBe(3);
    await inquiriesPageData({ view: "renewals" });
    expect(recommendedRenewals.mock.calls[0]!.at(-1)).toBe(3);
  });

  it("offers the export only with inquiry:export, and reads staff only for those who may reassign", async () => {
    without("inquiry:export");
    expect((await inquiriesPageData({})).add.canExport).toBe(false);
    expect(listAssignableStaff).not.toHaveBeenCalled();
    without();
    expect((await inquiriesPageData({})).add.canExport).toBe(true);
  });
});
