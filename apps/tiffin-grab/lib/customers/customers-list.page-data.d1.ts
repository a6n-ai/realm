import { and, eq, gte, sql } from "drizzle-orm";
import { DAY_MS } from "@foundry/commons/util/dates";
import { orderFormCatalog } from "@/app/(dashboard)/dashboard/_order/order-form-catalog";
import { parseCustomerList } from "@/lib/customers/customer-list-query.pure";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { can } from "@/lib/auth/guards.d1";
import { loadCatalogSnapshotD1 } from "@/lib/catalog/load.d1";
import { requestNow } from "@/lib/dates/request-now";
import { listActiveLeadSources } from "@/lib/inquiries/lead-sources.service.d1";
import { customersListHref } from "@/lib/list/customers-drill";
import { epochBoundsWhere } from "@/lib/list/default-month.pure";
import { withDefaultMonthD1, withListDatesD1 } from "@/lib/list/default-month.d1";
import { enabledCategories } from "@/lib/menu/dish-categories.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { countPendingInvites, listCustomersPage } from "@/lib/wire/customers.d1";

type Search = Record<string, string | undefined>;

// The caller gates the page (customer:read); what a section needs beyond that is checked here.
export async function customersFrameD1(search: Search) {
  const canFinance = await can({ finance: ["read"] });
  return {
    canFinance,
    tab: search.tab === "payments" && canFinance ? ("payments" as const) : ("all" as const),
    dateBy: search.dateBy === "ordered" ? ("ordered" as const) : ("joined" as const),
  };
}

export async function customerStatsD1(db: Db, search: Search) {
  const { timezone } = await getAppSettingsD1(db);
  const sp = withDefaultMonthD1(search, timezone);
  const now = requestNow();
  const weekAgo = now - 7 * DAY_MS;
  // Non-cancelled only: same definition as listCustomersPage customerType filters.
  const oc = db
    .select({ userId: s.orders.userId, c: sql<number>`count(*)`.as("c") })
    .from(s.orders)
    .where(sql`${s.orders.status} <> 'cancelled'`)
    .groupBy(s.orders.userId)
    .as("oc");
  const [[row], [week]] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)`.mapWith(Number),
        withOrders: sql<number>`count(*) filter (where ${oc.c} > 0)`.mapWith(Number),
        repeat: sql<number>`count(*) filter (where ${oc.c} >= 2)`.mapWith(Number),
      })
      .from(s.users)
      .leftJoin(oc, eq(oc.userId, s.users.id))
      .where(and(eq(s.users.role, "user"), epochBoundsWhere(s.users.createdAt, sp))),
    db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(s.users).where(and(eq(s.users.role, "user"), gte(s.users.createdAt, weekAgo))),
  ]);
  const pct = (n: number) => (row!.total > 0 ? `${Math.round((n / row!.total) * 100)}% of customers` : "—");
  return [
    { key: "total" as const, label: "Total customers", value: row!.total, hint: "joined in selected dates", href: customersListHref(sp) },
    { key: "ordered" as const, label: "With orders", value: row!.withOrders, hint: pct(row!.withOrders), href: customersListHref(sp, { customerType: "ordered" }) },
    { key: "none" as const, label: "No order yet", value: row!.total - row!.withOrders, hint: "signed up, never ordered", href: customersListHref(sp, { customerType: "none" }) },
    { key: "repeat" as const, label: "Repeat buyers", value: row!.repeat, hint: `2+ orders · ${pct(row!.repeat)}`, href: customersListHref(sp, { customerType: "repeat" }) },
    { key: "week" as const, label: "New this week", value: week!.n, hint: "joined in the last 7 days", href: customersListHref(sp, { from: String(weekAgo), to: String(now) }) },
  ];
}

export async function customerListDataD1(db: Db, search: Search, canFinance: boolean) {
  const { timezone } = await getAppSettingsD1(db);
  const query = parseCustomerList(withListDatesD1(search, timezone));
  const { condition, page, custom } = query;
  // Ranking by lifetime paid is finance data too.
  const sort = !canFinance && query.sort.column === "paid" ? { column: "latestOrder" as const, dir: "desc" as const } : query.sort;
  const result = await listCustomersPage(condition, page, sort, custom, { withPayments: canFinance });
  return { rows: result.items, total: result.total, page: page.page, size: page.size, sort };
}

/** How many customers still lack an invite; null for a viewer who cannot send them. */
export async function pendingInvitesD1(): Promise<number | null> {
  if (!(await can({ customer: ["manage"] }))) return null;
  return countPendingInvites();
}

/** What the New customer form picks from; null for a viewer who cannot create one. */
export async function newCustomerDataD1(db: Db) {
  if (!(await can({ customer: ["write"] }))) return null;
  const settings = await getAppSettingsD1(db);
  const [sources, catalog, slots] = await Promise.all([listActiveLeadSources(db), loadCatalogSnapshotD1(db, settings), enabledCategories(db)]);
  return { defaultCountry: settings.defaultCountry, sources, catalog: orderFormCatalog(catalog), enabledSlots: slots.map((c) => ({ key: c.key, label: c.label })) };
}
