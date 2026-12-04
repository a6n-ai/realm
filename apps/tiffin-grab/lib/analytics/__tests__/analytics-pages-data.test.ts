// @vitest-db
import { describe, expect, it } from "vitest";
import { buildAnalyticsScope } from "../metrics/scope";
import * as complaints from "../pages/complaints.page-data";
import * as customers from "../pages/customers.page-data";
import * as employees from "../pages/employees.page-data";
import * as leads from "../pages/leads.page-data";
import * as operations from "../pages/operations.page-data";
import * as overview from "../pages/overview.page-data";
import * as profitability from "../pages/profitability.page-data";
import * as revenue from "../pages/revenue.page-data";

// Against the seeded database: every section the browser receives is plain data.
const scope = buildAnalyticsScope({ range: "last-30" }, "all", "America/Toronto");
const plain = async (sections: Promise<unknown>[]) => {
  const out = await Promise.all(sections);
  // A Date, a function or a bigint would not survive the round trip.
  expect(JSON.parse(JSON.stringify(out))).toEqual(out);
  return out;
};

describe("analytics page data", () => {
  it("customers sections serialise", async () => {
    const [stats] = await plain([
      customers.customersStats(scope),
      customers.customersSignups(scope),
      customers.customersCalendar(scope),
      customers.customersMix(scope),
      customers.customersCities(scope),
    ]);
    expect(stats).toHaveLength(4);
  });

  it("leads sections serialise", async () => {
    const s = leads.leadsSources(scope);
    const [stats] = await plain([
      leads.leadsStats(s),
      leads.leadsStages(s),
      leads.leadsFlow(s),
      leads.leadsBySource(s),
      leads.leadsLostReasons(s),
      leads.leadsRenewalRounds(s),
    ]);
    expect(stats).toHaveLength(4);
  });

  it("employees sections serialise", async () => {
    const s = employees.employeesSources(scope);
    const [stats] = await plain([
      employees.employeesStats(s),
      employees.employeesCards(s),
      employees.employeesRevenue(s),
      employees.employeesWorkload(s),
      employees.employeesLeads(s),
      employees.employeesTickets(s),
      employees.employeesTable(s),
    ]);
    expect(stats).toHaveLength(4);
  });

  it("complaints sections serialise", async () => {
    const [stats] = await plain([
      complaints.complaintsKpis(scope),
      complaints.complaintsAttention(scope),
      complaints.complaintsCalendar(scope),
      complaints.complaintsZones(scope),
      complaints.complaintsCategories(scope),
      complaints.complaintsSubcategories(scope),
      complaints.complaintsStatuses(scope),
      complaints.complaintsPlans(scope),
      complaints.complaintsRepeats(scope),
    ]);
    expect(stats).toHaveLength(4);
  });

  it("operations sections serialise", async () => {
    const s = operations.operationsSources(scope);
    const [stats] = await plain([operations.operationsStats(s), operations.operationsCalendar(s), operations.operationsDrivers(s), operations.operationsSkips(s), operations.operationsStatuses(s)]);
    expect(stats).toHaveLength(4);
  });

  it("profitability sections serialise", async () => {
    const s = profitability.profitabilitySources(profitability.profitabilityView(scope, { view: "weekly" }));
    const [headline] = await plain([
      profitability.profitabilityHeadline(s),
      profitability.profitabilityNav(s),
      profitability.profitabilityAssumptions(s),
      profitability.profitabilityMigrated(s),
      profitability.profitabilityUnrated(s),
      profitability.profitabilityCards(s),
      profitability.profitabilityTrend(s),
      profitability.profitabilityCosts(s),
      profitability.profitabilityOrderWeeks(s),
    ]);
    expect(headline).toHaveLength(4);
  });

  it("overview sections serialise", async () => {
    const s = overview.overviewSources(scope);
    const [stats] = await plain([overview.overviewStats(s, {}), overview.overviewTrend(s), overview.overviewCohort(s), overview.overviewTrial(s), overview.overviewStatus(s), overview.overviewScorecard(s)]);
    expect(stats).toHaveLength(8);
  });

  it("revenue sections serialise", async () => {
    const s = revenue.revenueSources(scope);
    const [kpis] = await plain([
      revenue.revenueKpis(s), revenue.revenueRange(s), revenue.revenueTrend(s), revenue.revenueCalendar(s), revenue.revenueOwed(s),
      revenue.revenueStatuses(s), revenue.revenueMethods(s), revenue.revenueDiscounts(s), revenue.revenueFree(s), revenue.revenueNeedsReview(s),
    ]);
    expect(kpis).toHaveLength(8);
  });
});
