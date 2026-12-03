import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { parseFilterState } from "@/components/ds";
import { can } from "@/lib/auth/guards";
import { customerGroupStats, getCustomerGroup, groupStats, listCustomerGroups, listGroupActions, type GroupActionRow } from "@/lib/customer-groups/customer-groups.service";
import { hrefWithDates } from "@/lib/dates/range-params";
import { epochRange, withDefaultMonth, withListDates } from "@/lib/list/default-month";
import { listOrderCities, MAX_REVIEW_ROWS } from "@/lib/services/customer-payouts.service";
import { getAppSettings } from "@/lib/settings";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

// An action's params and result are stored JSON; `unknown` alone does not pass the serializer's type check.
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type WireAction = Omit<GroupActionRow, "params" | "result"> & { params: Record<string, Json>; result: Record<string, Json> };

export const loadCustomerGroups = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ customer: ["manage"] });
    const statsQuery = await withDefaultMonth(data as { from?: string; to?: string; q?: string; page?: string; size?: string });
    const sp = await withListDates(data as { from?: string; to?: string; q?: string; page?: string; size?: string });
    const { page } = parseFilterState([{ kind: "search", fields: ["name"] }], sp);
    const wallet = await can({ wallet: ["read"] });
    const [stats, { rows, total }, cities] = await Promise.all([
      customerGroupStats(epochRange(statsQuery), { wallet }),
      listCustomerGroups({ page: page.page, size: page.size, range: epochRange(sp), q: sp.q }),
      listOrderCities(),
    ]);
    return {
      stats: {
        groups: stats.groups,
        members: stats.members,
        emailsSent: stats.emailsSent,
        wallet: wallet ? { actions: stats.actions, coinsViaGroups: stats.coinsViaGroups } : null,
      },
      groupsHref: hrefWithDates("/dashboard/customer-groups", statsQuery),
      rows,
      total,
      page: page.page,
      size: page.size,
      cities,
      maxRows: MAX_REVIEW_ROWS,
    };
  });

export const loadCustomerGroup = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.string().parse(raw))
  .handler(async ({ data }) => {
    await guard({ customer: ["manage"] });
    const [canWallet, canFinance] = await Promise.all([can({ wallet: ["read"] }), can({ finance: ["read"] })]);
    const detail = await getCustomerGroup(data, { wallet: canWallet, finance: canFinance });
    if (!detail) notFound();
    const [actions, { timezone }] = await Promise.all([listGroupActions(data, { wallet: canWallet }), getAppSettings()]);
    const s = groupStats(detail, actions, { wallet: canWallet });
    const { publicId, name, createdAt, createdBy, memberCount, lastAction } = detail.group;
    return {
      group: { publicId, name, createdAt, createdBy, memberCount, lastAction },
      members: detail.members,
      actions: actions as unknown as WireAction[],
      stats: { members: s.members, emailOn: s.emailOn, coinsGiven: canWallet ? s.coinsGiven : null, actionsRun: s.actionsRun, lastAction: s.lastAction },
      timezone,
      canWallet,
      canFinance,
    };
  });
