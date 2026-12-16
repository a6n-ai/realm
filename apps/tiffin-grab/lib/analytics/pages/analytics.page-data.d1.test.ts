import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { analyticsPagesD1 } from "./analytics.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const settled = async (o: Record<string, unknown>) => Object.fromEntries(await Promise.all(Object.entries(o).map(async ([k, v]) => [k, await v])));

describe("analytics pages on D1", () => {
  it("answers every tab for a platform admin over seeded orders, and denies a customer", async () => {
    const a = await seedRows(h.db, [{ date: "2031-08-04" }]);
    const staff = (await seedRows(h.db, [{ date: "2031-08-05" }])).order.userId!;
    await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, staff));
    await h.db.insert(s.member).values({ organizationId: a.org.id, userId: staff, role: "owner" } as never);
    const p = analyticsPagesD1(h.db);

    current = { user: { id: a.order.userId, role: "user", platformRole: null }, session: { activeOrganizationId: a.org.id } };
    expect(await p.shell.analyticsShellData()).toMatchObject({ noAccess: true });

    current = { user: { id: staff, role: "member", platformRole: "super_admin" }, session: { activeOrganizationId: a.org.id } };
    const shell = await p.shell.analyticsShellData();
    if (shell.noAccess) throw new Error("expected access");
    expect(shell.allowedTabs).toHaveLength(9);

    const scopeFor = async (tab: string) => {
      const r = await p.shell.analyticsTabScope(`/dashboard/analytics/${tab}`, {});
      if (r.state !== "ready") throw new Error(`${tab}: ${r.state}`);
      return r.scope;
    };

    const revenue = await scopeFor("revenue");
    const rs = p.revenue.revenueSources(revenue);
    expect(await settled({ range: p.revenue.revenueRange(rs), kpis: p.revenue.revenueKpis(rs), trend: p.revenue.revenueTrend(rs), calendar: p.revenue.revenueCalendar(rs), owed: p.revenue.revenueOwed(rs), statuses: p.revenue.revenueStatuses(rs), methods: p.revenue.revenueMethods(rs), discounts: p.revenue.revenueDiscounts(rs), free: p.revenue.revenueFree(rs), review: p.revenue.revenueNeedsReview(rs) })).toBeTruthy();

    const overview = await scopeFor("overview");
    const os = p.overview.overviewSources(overview);
    expect(await settled({ stats: p.overview.overviewStats(os, {}), trend: p.overview.overviewTrend(os), cohort: p.overview.overviewCohort(os), trial: p.overview.overviewTrial(os), status: p.overview.overviewStatus(os), scorecard: p.overview.overviewScorecard(os) })).toBeTruthy();

    const profit = await scopeFor("profitability");
    const view = p.profitability.profitabilityView(profit, {});
    const ps = p.profitability.profitabilitySources(view);
    expect(await settled({ nav: p.profitability.profitabilityNav(ps), assumptions: p.profitability.profitabilityAssumptions(ps), headline: p.profitability.profitabilityHeadline(ps), migrated: p.profitability.profitabilityMigrated(ps), unrated: p.profitability.profitabilityUnrated(ps), cards: p.profitability.profitabilityCards(ps), trend: p.profitability.profitabilityTrend(ps), costs: p.profitability.profitabilityCosts(ps), weeks: p.profitability.profitabilityOrderWeeks(ps) })).toBeTruthy();

    const products = await scopeFor("products");
    const prs = p.products.productsSources(products, true);
    expect(await settled({ context: p.products.productsContext(prs), stats: p.products.productsStats(prs), sizes: p.products.productsSizes(prs), tiers: p.products.productsTiers(prs), diet: p.products.productsTierByDiet(prs), addons: p.products.productsAddons(prs), lengths: p.products.productsLengths(prs), sales: p.products.productsSales(prs), dishes: p.products.productsDishes(prs) })).toBeTruthy();

    const customers = await scopeFor("customers");
    expect(await settled({ stats: p.customers.customersStats(customers), signups: p.customers.customersSignups(customers), calendar: p.customers.customersCalendar(customers), mix: p.customers.customersMix(customers), cities: p.customers.customersCities(customers) })).toBeTruthy();

    const ops = await scopeFor("operations");
    const opss = p.operations.operationsSources(ops);
    expect(await settled({ stats: p.operations.operationsStats(opss), calendar: p.operations.operationsCalendar(opss), drivers: p.operations.operationsDrivers(opss), skips: p.operations.operationsSkips(opss), statuses: p.operations.operationsStatuses(opss) })).toBeTruthy();

    const leads = await scopeFor("leads");
    const ls = p.leads.leadsSources(leads);
    expect(await settled({ stats: p.leads.leadsStats(ls), stages: p.leads.leadsStages(ls), flow: p.leads.leadsFlow(ls), sources: p.leads.leadsBySource(ls), lost: p.leads.leadsLostReasons(ls), rounds: p.leads.leadsRenewalRounds(ls) })).toBeTruthy();

    const emp = await scopeFor("employees");
    const es = p.employees.employeesSources(emp);
    expect(await settled({ stats: p.employees.employeesStats(es), cards: p.employees.employeesCards(es), revenue: p.employees.employeesRevenue(es), workload: p.employees.employeesWorkload(es), leads: p.employees.employeesLeads(es), tickets: p.employees.employeesTickets(es), table: p.employees.employeesTable(es) })).toBeTruthy();

    const cs = await scopeFor("complaints");
    expect(await settled({ kpis: p.complaints.complaintsKpis(cs), attention: p.complaints.complaintsAttention(cs), calendar: p.complaints.complaintsCalendar(cs), zones: p.complaints.complaintsZones(cs), categories: p.complaints.complaintsCategories(cs), sub: p.complaints.complaintsSubcategories(cs), statuses: p.complaints.complaintsStatuses(cs), plans: p.complaints.complaintsPlans(cs), repeats: p.complaints.complaintsRepeats(cs) })).toBeTruthy();
  });
});
