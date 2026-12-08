// @vitest-db
import { beforeEach, describe, expect, it, vi } from "vitest";

const grants = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (p: Record<string, string[]>) => Object.entries(p).every(([r, actions]) => actions.every((a) => grants.has(`${r}:${a}`))) }));
const listCustomersPage = vi.fn(async (..._args: unknown[]) => ({ items: [], total: 0 }));
const countPendingInvites = vi.fn(async () => 7);
vi.mock("@/lib/services/customers.service", () => ({ listCustomersPage, countPendingInvites }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto", defaultCountry: "CA" }) }));
const loadCatalogSnapshot = vi.fn(async () => ({ plans: [], mealSizes: [], frequencies: [], durations: [], discounts: [] }));
vi.mock("@/lib/catalog/load", () => ({ loadCatalogSnapshot }));
vi.mock("@/lib/inquiries/lead-sources.service", () => ({ listActiveLeadSources: async () => [] }));
vi.mock("@/lib/menu/dish-categories.service", () => ({ dishCategoriesService: { enabledCategories: async () => [] } }));

const { customerListData, customersFrame, newCustomerData, pendingInvites } = await import("../customers-list.page-data");

beforeEach(() => {
  vi.clearAllMocks();
  grants.clear();
  grants.add("customer:read");
});

const search = { tab: "payments", sort: "paid", dir: "desc" };

describe("customers list data", () => {
  it("without finance:read the payments tab is refused and no paid total is queried or ranked on", async () => {
    const frame = await customersFrame(search);
    expect(frame).toMatchObject({ tab: "all", canFinance: false });
    const list = await customerListData(search, frame.canFinance);
    expect(listCustomersPage.mock.calls[0]![4]).toEqual({ withPayments: false });
    expect(list.sort).toEqual({ column: "latestOrder", dir: "desc" });
  });

  it("with finance:read the payments tab opens, ranked by paid", async () => {
    grants.add("finance:read");
    const frame = await customersFrame(search);
    expect(frame).toMatchObject({ tab: "payments", canFinance: true });
    expect((await customerListData(search, frame.canFinance)).sort.column).toBe("paid");
    expect(listCustomersPage.mock.calls[0]![4]).toEqual({ withPayments: true });
  });

  it("counts pending invites only for customer:manage", async () => {
    expect(await pendingInvites()).toBeNull();
    expect(countPendingInvites).not.toHaveBeenCalled();
    grants.add("customer:manage");
    expect(await pendingInvites()).toBe(7);
  });

  it("loads the New customer form only for customer:write", async () => {
    expect(await newCustomerData()).toBeNull();
    expect(loadCatalogSnapshot).not.toHaveBeenCalled();
    grants.add("customer:write");
    expect(await newCustomerData()).toMatchObject({ defaultCountry: "CA", sources: [], enabledSlots: [] });
  });
});
