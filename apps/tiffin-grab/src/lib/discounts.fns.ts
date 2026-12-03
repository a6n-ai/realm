import { createServerFn } from "@tanstack/react-start";
import { pageOrder } from "@foundry/database";
import { DAY_MS } from "@foundry/commons/util/dates";
import { pageOffset } from "@foundry/design-system/filters/parse-filter-state";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { and, asc, desc, eq, ilike, notInArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { CouponSortColumn } from "@/app/(dashboard)/dashboard/discounts/coupons/page";
import type { DiscountLogSortColumn } from "@/app/(dashboard)/dashboard/discounts/logs/page";
import type { IssuedCode } from "@/app/(dashboard)/dashboard/discounts/staff-codes/staff-codes";
import { parseFilterState } from "@/components/ds";
import { db } from "@/db/client";
import { couponRedemptions, coupons, customerGroups, orders, users } from "@/db/schema";
import { can } from "@/lib/auth/guards";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { getDiscountPolicy } from "@/lib/coupons/discount-policy-settings";
import { ALL_KINDS, CREATABLE_KINDS, KIND_LABELS, POLICY_KINDS } from "@/lib/coupons/kind-labels";
import { listCodeIssuers, listStaffCodes, STAFF_CODE_SORT_COLUMNS, type StaffCodeKind, type StaffCodeSortColumn } from "@/lib/coupons/staff-codes.service";
import { couponStatus } from "@/lib/coupons/status";
import { couponLiveSql } from "@/lib/coupons/status-sql";
import { findCustomerGroup } from "@/lib/customer-groups/customer-groups.service";
import { setDateParams } from "@/lib/dates/range-params";
import { requestNow } from "@/lib/dates/request-now";
import { epochBoundsWhere, withDefaultMonth, withListDates } from "@/lib/list/default-month";
import { getPaymentConfig } from "@/lib/payments/payment-config";
import { activeStaffWhere } from "@/lib/staff/staff-roster";
import { getMoneyFormatter } from "@/lib/settings";
import { COUPONS_SPEC, DISCOUNT_LOGS_SPEC, KINDS_SPEC, REP_SPEC, STAFF_CODE_TYPES, staffCodesSpec } from "../components/discount-specs";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);
type Query = ReturnType<typeof query>;

const COUPON_SORT_COL = {
  code: coupons.code,
  kind: coupons.kind,
  autoApply: coupons.autoApply,
  visible: coupons.visible,
  window: coupons.startsAt,
  stackable: coupons.stackable,
  status: coupons.active,
} as const;

export const loadCoupons = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ discount: ["read"] });
    const sp = await withDefaultMonth<Query>(data);
    const sort: SortState<CouponSortColumn> = parseSort(
      sp,
      ["code", "kind", "autoApply", "visible", "window", "stackable", "status"],
      { column: "window", dir: "desc" },
    );

    const kind = CREATABLE_KINDS.find((k) => k === sp.kind);
    const q = sp.q?.trim();
    const col = COUPON_SORT_COL[sort.column];
    const primary = sort.dir === "asc" ? asc(col) : desc(col);

    // Project to public_id + display fields only — no bigint ids reach the client.
    // Rep coupons (daily and staff-issued codes) belong to the rep allowance, never hand-managed here.
    // createdAt desc is the stable tiebreaker under every sort.
    const couponRows = await db
      .select({
        publicId: coupons.publicId,
        code: coupons.code,
        kind: coupons.kind,
        name: coupons.name,
        description: coupons.description,
        valuePct: coupons.valuePct,
        valueAmount: coupons.valueAmount,
        minSubtotal: coupons.minSubtotal,
        maxRedemptions: coupons.maxRedemptions,
        maxPerUser: coupons.maxPerUser,
        redemptionCount: coupons.redemptionCount,
        stackable: coupons.stackable,
        autoApply: coupons.autoApply,
        visible: coupons.visible,
        planTypes: coupons.planTypes,
        allowedPaymentMethods: coupons.allowedPaymentMethods,
        startsAt: coupons.startsAt,
        expiresAt: coupons.expiresAt,
        active: coupons.active,
        config: coupons.config,
        customerGroupPublicId: customerGroups.publicId,
        groupName: customerGroups.name,
      })
      .from(coupons)
      .leftJoin(customerGroups, eq(customerGroups.id, coupons.customerGroupId))
      .where(and(
        notInArray(coupons.kind, ["rep_daily", "rep_code"]),
        epochBoundsWhere(coupons.createdAt, sp),
        kind ? eq(coupons.kind, kind) : undefined,
        q ? or(ilike(coupons.code, `%${q}%`), ilike(coupons.name, `%${q}%`)) : undefined,
      ))
      .orderBy(primary, desc(coupons.createdAt));

    // Hand-made coupons are a small set: the cards count the date/kind set; status, auto-apply
    // and expiring narrow the table only, so a card still matches its own drill.
    const { page } = parseFilterState(COUPONS_SPEC, sp);
    const now = requestNow();
    const weekOut = now + 7 * DAY_MS;
    const isLive = (c: (typeof couponRows)[number]) => couponStatus(c, now) === "active";
    const isExpiring = (c: (typeof couponRows)[number]) => c.active && c.expiresAt != null && c.expiresAt > now && c.expiresAt <= weekOut;
    const live = couponRows.filter(isLive);
    const shown = couponRows.filter((c) => {
      if (sp.status === "active" && !c.active) return false;
      if (sp.status === "disabled" && c.active) return false;
      if (sp.status === "live" && !isLive(c)) return false;
      if (sp.auto === "1" && !c.autoApply) return false;
      if (sp.expiring === "1" && !isExpiring(c)) return false;
      return true;
    });
    const href = (over: { status?: string; auto?: string; expiring?: string } = {}) => {
      const qs = new URLSearchParams();
      setDateParams(qs, sp);
      if (kind) qs.set("kind", kind);
      if (q) qs.set("q", q);
      if (over.status) qs.set("status", over.status);
      if (over.auto) qs.set("auto", over.auto);
      if (over.expiring) qs.set("expiring", over.expiring);
      const s = qs.toString();
      return s ? `/dashboard/discounts/coupons?${s}` : "/dashboard/discounts/coupons";
    };
    const stats = [
      { label: "Coupons", value: couponRows.length.toLocaleString(), href: href() },
      { label: "Live", value: live.length.toLocaleString(), hint: "Active and not expired", href: href({ status: "live" }) },
      { label: "Auto-apply", value: live.filter((c) => c.autoApply).length.toLocaleString(), href: href({ status: "live", auto: "1" }) },
      { label: "Expiring in 7 days", value: live.filter(isExpiring).length.toLocaleString(), href: href({ expiring: "1" }) },
      { label: "Redemptions", value: couponRows.reduce((n, c) => n + c.redemptionCount, 0).toLocaleString() },
    ];
    const canFinance = await can({ finance: ["read"] });
    const foodCategories = (await foodCategoryRef()).map((c) => ({ value: c.key, label: c.active ? c.name : `${c.name} (off)` }));
    const paymentMethods = canFinance
      ? (await getPaymentConfig()).methods.map((m) => ({ value: m.id, label: m.id === "stripe" ? "Card" : m.label }))
      : [];
    const groupId = sp.newForGroup;
    const presetGroup = groupId ? await findCustomerGroup(groupId) : null;
    return { coupons: shown, paymentMethods, foodCategories, stats, sort, pagination: page, presetGroup, groupMissing: !!groupId && !presetGroup };
  });

export const loadDiscountKinds = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ discount: ["read"] });
    const usd = await getMoneyFormatter();
    const sp = await withDefaultMonth<Query>(data);
    const now = requestNow();

    const [policy, liveByKind, byKind] = await Promise.all([
      getDiscountPolicy(),
      db
        .select({ kind: coupons.kind, n: sql<number>`cast(count(*) as int)` })
        .from(coupons)
        .where(couponLiveSql(now))
        .groupBy(coupons.kind),
      // Redemptions in the section date range, grouped by the coupon's kind.
      db
        .select({
          kind: coupons.kind,
          uses: sql<number>`cast(count(*) as int)`,
          discounted: sql<string>`coalesce(sum(${couponRedemptions.amountApplied}), 0)`,
        })
        .from(couponRedemptions)
        .innerJoin(coupons, eq(coupons.id, couponRedemptions.couponId))
        .where(epochBoundsWhere(couponRedemptions.createdAt, sp))
        .groupBy(coupons.kind)
        .orderBy(desc(sql`count(*)`)),
    ]);

    const top = byKind[0];
    const liveTotal = liveByKind.reduce((n, k) => n + k.n, 0);
    const stats = [
      { label: "Kinds enabled", value: `${POLICY_KINDS.filter((k) => policy.enabledKinds.includes(k)).length} of ${POLICY_KINDS.length}` },
      { label: "Live coupons", value: liveTotal.toLocaleString(), hint: "Active and not expired" },
      { label: "Redemptions", value: byKind.reduce((n, k) => n + k.uses, 0).toLocaleString() },
      { label: "Total discounted", value: usd(byKind.reduce((n, k) => n + Number(k.discounted), 0)) },
      { label: "Top kind", value: top ? KIND_LABELS[top.kind] : "—", hint: top ? `${top.uses.toLocaleString()} uses` : "No uses in these dates" },
    ];

    const q = sp.q?.trim().toLowerCase() ?? "";
    const rows = POLICY_KINDS.map((k) => {
      const used = byKind.find((r) => r.kind === k);
      return {
        kind: k,
        label: KIND_LABELS[k],
        live: liveByKind.find((r) => r.kind === k)?.n ?? 0,
        uses: used?.uses ?? 0,
        discounted: Number(used?.discounted ?? 0),
      };
    }).filter((r) =>
      (!sp.status || policy.enabledKinds.includes(r.kind) === (sp.status === "on")) &&
      (!q || r.label.toLowerCase().includes(q)),
    );
    const { page } = parseFilterState(KINDS_SPEC, sp);

    return { stats, policy, rows, pagination: page };
  });

const customer = alias(users, "customer");
const redeemer = alias(users, "redeemer");

const LOG_SORT_COL = {
  time: couponRedemptions.createdAt,
  coupon: coupons.code,
  user: customer.email,
  amount: couponRedemptions.amountApplied,
  order: orders.publicId,
  redeemedBy: redeemer.email,
} as const;

export const loadDiscountLogs = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ discount: ["read"] });
    const usd = await getMoneyFormatter();
    const canCustomer = await can({ customer: ["read"] });
    const sp = await withListDates<Query>(data);
    const sort: SortState<DiscountLogSortColumn> = parseSort(
      sp,
      canCustomer ? ["time", "coupon", "user", "amount", "order", "redeemedBy"] : ["time", "coupon", "amount", "order"],
      { column: "time", dir: "desc" },
    );

    const { page } = parseFilterState(DISCOUNT_LOGS_SPEC, sp);
    const kind = ALL_KINDS.find((k) => k === sp.kind);
    const q = sp.q?.trim();
    const where = and(
      epochBoundsWhere(couponRedemptions.createdAt, sp),
      kind ? eq(coupons.kind, kind) : undefined,
      q
        ? or(
            ilike(coupons.code, `%${q}%`),
            canCustomer ? ilike(customer.email, `%${q}%`) : undefined,
            canCustomer ? ilike(redeemer.email, `%${q}%`) : undefined,
            ilike(orders.publicId, `%${q}%`),
          )
        : undefined,
    );

    const [[agg], rows, [{ total }]] = await Promise.all([
      db
        .select({
          redemptions: sql<number>`cast(count(*) as int)`,
          discounted: sql<string>`coalesce(sum(${couponRedemptions.amountApplied}), 0)`,
          coupons: sql<number>`cast(count(distinct ${couponRedemptions.couponId}) as int)`,
          customers: sql<number>`cast(count(distinct ${couponRedemptions.userId}) as int)`,
        })
        .from(couponRedemptions)
        .leftJoin(coupons, eq(coupons.id, couponRedemptions.couponId))
        .leftJoin(customer, eq(customer.id, couponRedemptions.userId))
        .leftJoin(redeemer, eq(redeemer.id, couponRedemptions.redeemedBy))
        .leftJoin(orders, eq(orders.id, couponRedemptions.orderId))
        .where(where),
      db
        .select({
          publicId: couponRedemptions.publicId,
          createdAt: couponRedemptions.createdAt,
          amountApplied: couponRedemptions.amountApplied,
          code: coupons.code,
          email: canCustomer ? customer.email : sql<null>`null`,
          redeemedByEmail: canCustomer ? redeemer.email : sql<null>`null`,
          orderPublicId: orders.publicId,
        })
        .from(couponRedemptions)
        .leftJoin(coupons, eq(coupons.id, couponRedemptions.couponId))
        .leftJoin(customer, eq(customer.id, couponRedemptions.userId))
        .leftJoin(redeemer, eq(redeemer.id, couponRedemptions.redeemedBy))
        .leftJoin(orders, eq(orders.id, couponRedemptions.orderId))
        .where(where)
        .orderBy(...pageOrder(sort.dir, LOG_SORT_COL[sort.column], couponRedemptions.id))
        .limit(page.size)
        .offset(pageOffset(page.page, page.size)),
      db
        .select({ total: sql<number>`cast(count(*) as int)` })
        .from(couponRedemptions)
        .leftJoin(coupons, eq(coupons.id, couponRedemptions.couponId))
        .leftJoin(customer, eq(customer.id, couponRedemptions.userId))
        .leftJoin(redeemer, eq(redeemer.id, couponRedemptions.redeemedBy))
        .leftJoin(orders, eq(orders.id, couponRedemptions.orderId))
        .where(where),
    ]);

    // Cards follow the same date range and search as the table.
    const discounted = Number(agg.discounted);
    const logHref = () => {
      const qs = new URLSearchParams();
      setDateParams(qs, sp);
      if (kind) qs.set("kind", kind);
      if (q) qs.set("q", q);
      const s = qs.toString();
      return s ? `/dashboard/discounts/logs?${s}` : "/dashboard/discounts/logs";
    };
    const stats = [
      { label: "Redemptions", value: agg.redemptions.toLocaleString(), href: logHref() },
      { label: "Total discounted", value: usd(discounted) },
      { label: "Avg discount", value: usd(agg.redemptions ? discounted / agg.redemptions : 0) },
      { label: "Coupons used", value: agg.coupons.toLocaleString() },
      { label: "Customers", value: agg.customers.toLocaleString() },
    ];

    return { stats, rows, sort, total, page: page.page, size: page.size, canCustomer };
  });

export const loadRepAllowance = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ discount: ["read"] });
    const sp: Query = data;
    const { page } = parseFilterState(REP_SPEC, sp);

    // Project reps to public_id + display fields only — no bigint ids reach the client.
    const [reps, policy] = await Promise.all([
      db
        .select({ publicId: users.publicId, name: users.name, email: users.email, role: users.role })
        .from(users)
        .where(activeStaffWhere())
        .orderBy(users.name),
      getDiscountPolicy(),
    ]);

    const rd = policy.repDaily;
    const allowed = reps.filter((r) => rd.perRep[r.publicId]?.active !== false).length;
    const stats = [
      { label: "Staff discounts", value: rd.enabled ? "On" : "Off" },
      { label: "Staff allowed", value: `${rd.enabled ? allowed : 0} of ${reps.length}` },
      { label: "Default ceiling", value: `${rd.defaultCapPct}% · $${rd.defaultCapAmount}`, hint: "Lower of the two applies" },
      { label: "Discounts per day", value: rd.defaultDailyUses.toLocaleString(), hint: "Per staff member" },
      { label: "Code validity", value: `${rd.codeValidityHours} h`, hint: "Estimate and Create coupon codes" },
    ];

    const q = sp.q?.trim().toLowerCase() ?? "";
    const shownReps = reps.filter((r) =>
      (!sp.role || r.role === sp.role) &&
      (!sp.allowed || (rd.perRep[r.publicId]?.active !== false) === (sp.allowed === "yes")) &&
      (!q || [r.name, r.email].some((v) => v?.toLowerCase().includes(q))),
    );

    return { reps: shownReps, policy, stats, pagination: page };
  });

export const loadStaffCodes = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ discount: ["read"] });
    const usd = await getMoneyFormatter();
    const sp = await withListDates<Query>(data);
    const sort: SortState<StaffCodeSortColumn> = parseSort(sp, STAFF_CODE_SORT_COLUMNS, { column: "created", dir: "desc" });
    const now = requestNow();

    const staff = await listCodeIssuers();

    const issuers = staff.map((m) => ({ value: m.publicId, label: m.name ?? m.email ?? m.publicId }));
    const { page } = parseFilterState(staffCodesSpec(issuers), sp);

    const type = STAFF_CODE_TYPES.find((t) => t.value === sp.type)?.value as StaffCodeKind | undefined;
    const { rows, agg, total } = await listStaffCodes({
      now,
      dates: sp,
      type,
      issuer: sp.issuer,
      q: sp.q,
      status: sp.status,
      sort,
      size: page.size,
      offset: pageOffset(page.page, page.size),
      canCustomer: await can({ customer: ["read"] }),
    });

    const codes: IssuedCode[] = rows.map((c) => {
      const count = c.uses ?? 0;
      const maxUses = c.maxUses ?? 1;
      return {
        publicId: c.publicId,
        kind: c.kind === "rep_daily" ? "rep_daily" : "rep_code",
        code: c.code,
        amount: c.amount == null ? null : Number(c.amount),
        capPct: c.capPct == null ? null : Number(c.capPct),
        capAmount: c.capAmount == null ? null : Number(c.capAmount),
        note: c.note,
        createdAt: c.createdAt,
        expiresAt: c.expiresAt,
        issuer: c.issuerName ?? c.issuerEmail ?? "Unknown",
        uses: count,
        maxUses,
        status: count >= maxUses ? "used" : !c.active ? "revoked" : couponStatus(c, now) === "expired" ? "expired" : "unused",
        customer: c.customerName ?? c.customerEmail,
        orderPublicId: c.orderPublicId,
        applied: c.applied == null ? null : Number(c.applied),
      };
    });

    const href = (status?: string) => {
      const qs = new URLSearchParams();
      setDateParams(qs, sp);
      if (sp.type) qs.set("type", sp.type);
      if (sp.issuer) qs.set("issuer", sp.issuer);
      if (status) qs.set("status", status);
      const s = qs.toString();
      return s ? `/dashboard/discounts/staff-codes?${s}` : "/dashboard/discounts/staff-codes";
    };
    const stats = [
      { label: "Codes issued", value: agg.issued.toLocaleString(), hint: "Staff codes and daily coupons", href: href() },
      { label: "Used up", value: agg.used.toLocaleString(), href: href("used") },
      { label: "Open", value: agg.open.toLocaleString(), hint: "Uses left and still valid", href: href("unused") },
      { label: "Expired or revoked", value: (agg.issued - agg.used - agg.open).toLocaleString() },
      { label: "Given", value: usd(Number(agg.given)), hint: "Applied on orders" },
    ];

    return { stats, codes, issuers, sort, total, page: page.page, size: page.size };
  });
