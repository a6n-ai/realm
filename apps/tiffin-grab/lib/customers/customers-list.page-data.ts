import { and, eq, gte, sql } from "drizzle-orm";
import { DAY_MS } from "@foundry/commons/util/dates";
import { orderFormCatalog } from "@/app/(dashboard)/dashboard/_order/order-form-catalog";
import { customerListQuery } from "@/app/(dashboard)/dashboard/customers/list-query";
import { db } from "@/db/client";
import { orders, users } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { requestNow } from "@/lib/dates/request-now";
import { listActiveLeadSources } from "@/lib/inquiries/lead-sources.service";
import { customersListHref } from "@/lib/list/customers-drill";
import { epochBoundsWhere, withDefaultMonth } from "@/lib/list/default-month";
import { dishCategoriesService } from "@/lib/menu/dish-categories.service";
import { countPendingInvites, listCustomersPage } from "@/lib/services/customers.service";
import { getAppSettings } from "@/lib/settings";

type Search = Record<string, string | undefined>;

// Each app gates the page (customer:read) before calling these; what a section needs beyond that is checked here.

export async function customersFrame(search: Search) {
  const canFinance = await can({ finance: ["read"] });
  return {
    canFinance,
    tab: search.tab === "payments" && canFinance ? ("payments" as const) : ("all" as const),
    dateBy: search.dateBy === "ordered" ? ("ordered" as const) : ("joined" as const),
  };
}

export async function customerStats(search: Search) {
  const sp = await withDefaultMonth(search);
  const now = requestNow();
  const weekAgo = now - 7 * DAY_MS;
  // Non-cancelled only — same definition as listCustomersPage customerType filters.
  const oc = db
    .select({ userId: orders.userId, c: sql<number>`count(*)`.as("c") })
    .from(orders)
    .where(sql`${orders.status} <> 'cancelled'`)
    .groupBy(orders.userId)
    .as("oc");

  const [[s], [week]] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)`.mapWith(Number),
        withOrders: sql<number>`count(*) filter (where ${oc.c} > 0)`.mapWith(Number),
        repeat: sql<number>`count(*) filter (where ${oc.c} >= 2)`.mapWith(Number),
      })
      .from(users)
      .leftJoin(oc, eq(oc.userId, users.id))
      .where(and(eq(users.role, "user"), epochBoundsWhere(users.createdAt, sp))),
    db
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(users)
      .where(and(eq(users.role, "user"), gte(users.createdAt, weekAgo))),
  ]);

  const pct = (n: number) => (s!.total > 0 ? `${Math.round((n / s!.total) * 100)}% of customers` : "—");
  return [
    { key: "total" as const, label: "Total customers", value: s!.total, hint: "joined in selected dates", href: customersListHref(sp) },
    { key: "ordered" as const, label: "With orders", value: s!.withOrders, hint: pct(s!.withOrders), href: customersListHref(sp, { customerType: "ordered" }) },
    { key: "none" as const, label: "No order yet", value: s!.total - s!.withOrders, hint: "signed up, never ordered", href: customersListHref(sp, { customerType: "none" }) },
    { key: "repeat" as const, label: "Repeat buyers", value: s!.repeat, hint: `2+ orders · ${pct(s!.repeat)}`, href: customersListHref(sp, { customerType: "repeat" }) },
    { key: "week" as const, label: "New this week", value: week!.n, hint: "joined in the last 7 days", href: customersListHref(sp, { from: String(weekAgo), to: String(now) }) },
  ];
}

export async function customerListData(search: Search, canFinance: boolean) {
  const query = await customerListQuery(search);
  const { condition, page, custom } = query;
  // Ranking by lifetime paid is finance data too.
  const sort = !canFinance && query.sort.column === "paid" ? { column: "latestOrder" as const, dir: "desc" as const } : query.sort;
  const result = await listCustomersPage(condition, page, sort, custom, { withPayments: canFinance });
  return { rows: result.items, total: result.total, page: page.page, size: page.size, sort };
}

/** How many customers still lack an invite; null for a viewer who cannot send them. */
export async function pendingInvites(): Promise<number | null> {
  if (!(await can({ customer: ["manage"] }))) return null;
  return countPendingInvites();
}

/** What the New customer form picks from; null for a viewer who cannot create one. */
export async function newCustomerData() {
  if (!(await can({ customer: ["write"] }))) return null;
  const [{ defaultCountry }, sources, catalog, slots] = await Promise.all([
    getAppSettings(),
    listActiveLeadSources(),
    loadCatalogSnapshot(),
    dishCategoriesService.enabledCategories(),
  ]);
  return { defaultCountry, sources, catalog: orderFormCatalog(catalog), enabledSlots: slots.map((s) => ({ key: s.key, label: s.label })) };
}
