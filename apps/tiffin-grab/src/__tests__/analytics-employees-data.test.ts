import { describe, expect, it, vi } from "vitest";

const rep = {
  userId: "internal-user-1",
  publicId: "usr_pub1",
  name: "Asha",
  leadsWorked: 4,
  leadsConverted: 2,
  conversionRatePct: 50,
  ticketsResolved: 1,
  avgResolutionHours: 3,
  repDailyCoupons: 0,
  ordersOwned: 2,
  revenueOwned: 100,
  renewalRatePct: 50,
  actions: 7,
};
const getEmployeeRollup = vi.fn(async () => ({ rows: [rep], unassignedRevenue: 5 }));
vi.mock("@/lib/analytics/employees.service", () => ({ getEmployeeRollup }));
vi.mock("@/lib/settings", () => ({ getMoneyFormatter: async () => (n: number) => `$${n}` }));

const data = await import("@/lib/analytics/pages/employees.page-data");
const scope = { orgIds: "all", visible: "all", fromMs: 0, toMs: 1, tz: "America/Toronto", plans: [], mealSizes: [], zones: [], extra: {} } as never;

describe("employee analytics", () => {
  it("never sends a rep's internal user id, and reads the rollup once", async () => {
    const s = data.employeesSources(scope);
    const sent = JSON.stringify(
      await Promise.all([
        data.employeesStats(s),
        data.employeesCards(s),
        data.employeesRevenue(s),
        data.employeesWorkload(s),
        data.employeesLeads(s),
        data.employeesTickets(s),
        data.employeesTable(s),
      ]),
    );
    expect(sent).not.toContain("internal-user-1");
    expect(sent).toContain("owner=usr_pub1");
    expect(getEmployeeRollup).toHaveBeenCalledTimes(1);
  });
});
