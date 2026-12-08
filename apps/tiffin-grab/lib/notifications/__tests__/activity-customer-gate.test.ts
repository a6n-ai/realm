import { beforeEach, describe, expect, it, vi } from "vitest";

const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (perm: Record<string, string[]>) => granted.has(Object.keys(perm)[0]!) }));
vi.mock("@/lib/list/default-month", () => ({ withListDates: async (sp: object) => sp }));
const listCustomerActivitiesPage = vi.fn(async () => ({ items: [{ customerEmail: "a@test.invalid" }], total: 1 }));
vi.mock("@/lib/customer-activity/customer-activities-list.service", () => ({ listCustomerActivitiesPage }));

const { notificationActivityPageData } = await import("../activity.page-data");

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
});

describe("notification activity", () => {
  it("reads no customer activity without customer:read", async () => {
    expect(await notificationActivityPageData({})).toBeNull();
    expect(listCustomerActivitiesPage).not.toHaveBeenCalled();
  });

  it("lists it for a viewer who may see customers", async () => {
    granted.add("customer");
    expect((await notificationActivityPageData({}))?.total).toBe(1);
  });
});
