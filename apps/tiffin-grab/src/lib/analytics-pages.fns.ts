import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { firstAllowedTab, TAB_PERMS } from "@/app/(dashboard)/dashboard/analytics/tab-perms";
import * as complaints from "@/lib/analytics/pages/complaints.page-data";
import * as customers from "@/lib/analytics/pages/customers.page-data";
import * as employees from "@/lib/analytics/pages/employees.page-data";
import * as leads from "@/lib/analytics/pages/leads.page-data";
import * as operations from "@/lib/analytics/pages/operations.page-data";
import * as overview from "@/lib/analytics/pages/overview.page-data";
import * as products from "@/lib/analytics/pages/products.page-data";
import * as profitability from "@/lib/analytics/pages/profitability.page-data";
import * as revenue from "@/lib/analytics/pages/revenue.page-data";
import { analyticsShellData, analyticsTabScope } from "@/lib/analytics/pages/shell.page-data";
import { can } from "@/lib/auth/guards";
import { guard } from "./guarded";

const query = z.record(z.string(), z.string());

export const loadOperations = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/operations", data);
    if (tab.state !== "ready") return tab;
    const s = operations.operationsSources(tab.scope);
    return {
      state: tab.state,
      ...operations.operationsLayout(tab.scope),
      stats: operations.operationsStats(s),
      calendar: operations.operationsCalendar(s),
      drivers: operations.operationsDrivers(s),
      skips: operations.operationsSkips(s),
      statuses: operations.operationsStatuses(s),
    };
  });

export const loadProducts = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/products", data);
    if (tab.state !== "ready") return tab;
    const finance = await can({ finance: ["read"] });
    const s = products.productsSources(tab.scope, finance);
    return {
      state: tab.state,
      finance,
      context: products.productsContext(s),
      stats: products.productsStats(s),
      sizes: products.productsSizes(s),
      tiers: products.productsTiers(s),
      tierByDiet: products.productsTierByDiet(s),
      addons: products.productsAddons(s),
      lengths: products.productsLengths(s),
      sales: products.productsSales(s),
      dishes: products.productsDishes(s),
    };
  });

export const loadProfitability = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/profitability", data);
    if (tab.state !== "ready") return tab;
    const view = profitability.profitabilityView(tab.scope, data);
    const s = profitability.profitabilitySources(view);
    return {
      state: tab.state,
      grain: view.grain,
      nav: profitability.profitabilityNav(s),
      assumptions: profitability.profitabilityAssumptions(s),
      headline: profitability.profitabilityHeadline(s),
      migrated: profitability.profitabilityMigrated(s),
      unrated: profitability.profitabilityUnrated(s),
      cards: profitability.profitabilityCards(s),
      trend: profitability.profitabilityTrend(s),
      costs: profitability.profitabilityCosts(s),
      orderWeeks: profitability.profitabilityOrderWeeks(s),
    };
  });

export const loadCustomers = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/customers", data);
    if (tab.state !== "ready") return tab;
    return {
      state: tab.state,
      ...customers.customersLayout(tab.scope),
      stats: customers.customersStats(tab.scope),
      signups: customers.customersSignups(tab.scope),
      calendar: customers.customersCalendar(tab.scope),
      mix: customers.customersMix(tab.scope),
      cities: customers.customersCities(tab.scope),
    };
  });

export const loadLeads = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/leads", data);
    if (tab.state !== "ready") return tab;
    const s = leads.leadsSources(tab.scope);
    return {
      state: tab.state,
      stats: leads.leadsStats(s),
      stages: leads.leadsStages(s),
      flow: leads.leadsFlow(s),
      sources: leads.leadsBySource(s),
      lost: leads.leadsLostReasons(s),
      rounds: leads.leadsRenewalRounds(s),
    };
  });

export const loadEmployees = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/employees", data);
    if (tab.state !== "ready") return tab;
    const s = employees.employeesSources(tab.scope);
    return {
      state: tab.state,
      stats: employees.employeesStats(s),
      cards: employees.employeesCards(s),
      revenue: employees.employeesRevenue(s),
      workload: employees.employeesWorkload(s),
      leads: employees.employeesLeads(s),
      tickets: employees.employeesTickets(s),
      table: employees.employeesTable(s),
    };
  });

export const loadComplaints = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/complaints", data);
    if (tab.state !== "ready") return tab;
    const s = tab.scope;
    return {
      state: tab.state,
      ...complaints.complaintsLayout(s),
      kpis: complaints.complaintsKpis(s),
      attention: complaints.complaintsAttention(s),
      calendar: complaints.complaintsCalendar(s),
      zones: complaints.complaintsZones(s),
      categories: complaints.complaintsCategories(s),
      subcategories: complaints.complaintsSubcategories(s),
      statuses: complaints.complaintsStatuses(s),
      plans: complaints.complaintsPlans(s),
      repeats: complaints.complaintsRepeats(s),
    };
  });

export const loadAnalyticsShell = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ analytics: ["read"] });
  return analyticsShellData();
});

export const loadAnalyticsIndex = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ analytics: ["read"] });
  return firstAllowedTab(TAB_PERMS, (perms) => can(perms));
});

// Sections are returned unawaited: each streams to the browser as it resolves.
export const loadOverview = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/overview", data);
    if (tab.state !== "ready") return tab;
    const s = overview.overviewSources(tab.scope);
    return {
      state: tab.state,
      unit: overview.overviewUnit(tab.scope),
      stats: overview.overviewStats(s, data),
      trend: overview.overviewTrend(s),
      cohort: overview.overviewCohort(s),
      trial: overview.overviewTrial(s),
      status: overview.overviewStatus(s),
      scorecard: overview.overviewScorecard(s),
    };
  });

export const loadRevenue = createServerFn({ method: "GET" })
  .validator((raw: unknown) => query.parse(raw))
  .handler(async ({ data }) => {
    await guard({ analytics: ["read"] });
    const tab = await analyticsTabScope("/dashboard/analytics/revenue", data);
    if (tab.state !== "ready") return tab;
    const s = revenue.revenueSources(tab.scope);
    return {
      state: tab.state,
      ...revenue.revenueLayout(tab.scope),
      range: revenue.revenueRange(s),
      kpis: revenue.revenueKpis(s),
      trend: revenue.revenueTrend(s),
      calendar: revenue.revenueCalendar(s),
      owed: revenue.revenueOwed(s),
      statuses: revenue.revenueStatuses(s),
      methods: revenue.revenueMethods(s),
      discounts: revenue.revenueDiscounts(s),
      free: revenue.revenueFree(s),
      review: revenue.revenueNeedsReview(s),
    };
  });
