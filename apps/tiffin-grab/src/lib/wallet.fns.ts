import { createServerFn } from "@tanstack/react-start";
import { formatMoney } from "@foundry/commons";
import { parseSort, type SortState } from "@foundry/design-system/list-sort";
import { eventLabel } from "@relay/engine/ui/template-status";
import { z } from "zod";
import { parseFilterState } from "@/components/ds";
import { db } from "@/db/client";
import { walletLedger } from "@/db/schema";
import { findCustomerGroup, giveCoinsStats, giveFilterOptions, giveHistoryRows, type GiveSortColumn } from "@/lib/customer-groups/customer-groups.service";
import { requestNow } from "@/lib/dates/request-now";
import { hrefWithDates } from "@/lib/dates/range-params";
import { formatEpoch } from "@/lib/format/datetime";
import { epochRange, withDefaultMonth, withListDates } from "@/lib/list/default-month";
import { getReferralSettings } from "@/lib/referrals/referral-settings";
import { listReferrals, referralStats, type ReferralFriendStatus } from "@/lib/referrals/referrals.service";
import { REFERRAL_STATUS } from "@/lib/referrals/status";
import { listOrderCities, MAX_REVIEW_ROWS } from "@/lib/services/customer-payouts.service";
import { getAppSettings } from "@/lib/settings";
import { walletEntryLabel } from "@/lib/wallet/source-labels";
import { latestCoinRateValue, listWalletBalances, walletBalanceStats, type BalanceFilter, type BalanceSortColumn } from "@/lib/wallet/wallet-balances.service";
import { walletLedgerRows, walletLedgerStats, type WalletSortColumn } from "@/lib/wallet/wallet-ledger.service";
import { getCoinEarnPct, getMaxCoinPctOfSubtotal, getMaxCoinRedeemPctOfBalance, getMaxWalletBalance } from "@/lib/wallet/wallet-settings";
import { guard } from "./guarded";

// The facets these pages use, without the option icons: a ReactNode cannot cross a server function.
type PlainFacet = { kind: "select"; field: string; label: string; options: { value: string; label: string }[] } | { kind: "search"; fields: string[] };

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadWalletLedger = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ wallet: ["read"] });
    const statsQuery = await withDefaultMonth(data);
    // A text search spans all dates, like Orders; the cards above keep the picked range.
    const sp = await withListDates(data);
    const sort: SortState<WalletSortColumn> = parseSort(sp, ["time", "user", "event", "source", "coins", "order", "memo"], { column: "time", dir: "desc" });
    const direction = sp.direction === "credit" || sp.direction === "debit" ? sp.direction : undefined;
    const search: PlainFacet[] = [{ kind: "search", fields: ["memo", "user", "source", "order"] }];
    const { page } = parseFilterState(search, sp);
    const [{ agg }, { rows, total }, { timezone }, sources] = await Promise.all([
      walletLedgerStats(epochRange(statsQuery)),
      walletLedgerRows({ q: sp.q?.trim(), sourceType: sp.source || undefined, direction, range: epochRange(sp), sort, page }),
      getAppSettings(),
      db.selectDistinct({ sourceType: walletLedger.sourceType }).from(walletLedger),
    ]);
    const spec: PlainFacet[] = [
      { kind: "select", field: "source", label: "Source", options: sources.map((s) => ({ value: s.sourceType, label: walletEntryLabel(s.sourceType) })).sort((x, y) => x.label.localeCompare(y.label)) },
      { kind: "select", field: "direction", label: "Direction", options: [{ value: "credit", label: "Credit" }, { value: "debit", label: "Debit" }] },
      ...search,
    ];
    return {
      stats: { earned: agg.earned, spent: agg.spent, wallets: agg.wallets, entries: agg.entries },
      entriesHref: hrefWithDates("/dashboard/wallet/ledger", statsQuery),
      spec,
      sort,
      total,
      page: page.page,
      size: page.size,
      rows: rows.map((r) => ({
        publicId: r.publicId,
        when: formatEpoch(r.createdAt, { mode: "datetime", timeZone: timezone }),
        direction: r.direction,
        eventLabel: r.eventType ? eventLabel(r.eventType) : null,
        sourceType: walletEntryLabel(r.sourceType),
        coins: r.coins,
        memo: r.memo,
        who: r.email,
        whoHref: r.userPublicId ? `/dashboard/customers/${r.userPublicId}/wallet` : null,
        orderLabel: r.orderPublicId,
        orderHref: r.orderPublicId ? `/dashboard/orders/${r.orderPublicId}` : null,
      })),
    };
  });

export const loadWalletBalances = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ wallet: ["read"] });
    const sp = await withDefaultMonth(data);
    const range = epochRange(sp);
    const sort: SortState<BalanceSortColumn> = parseSort(sp, ["customer", "balance", "value", "earned", "redeemed", "last"], { column: "balance", dir: "desc" });
    const spec: PlainFacet[] = [
      { kind: "select", field: "balance", label: "Balance", options: [{ value: "has", label: "Has balance" }, { value: "zero", label: "Zero" }] },
      { kind: "search", fields: ["name", "email", "phone"] },
    ];
    const { page } = parseFilterState(spec, sp);
    const filter: BalanceFilter | undefined = sp.balance === "has" || sp.balance === "zero" ? sp.balance : undefined;
    const [stats, { rows, total }, { timezone, currency }] = await Promise.all([
      walletBalanceStats(range),
      listWalletBalances({ q: sp.q?.trim(), filter, sort, page, range }),
      getAppSettings(),
    ]);
    const money = (v: number | null) => (v == null ? "—" : formatMoney(v, currency));
    return {
      stats: { outstanding: stats.outstanding, value: money(stats.value), walletsWithBalance: stats.walletsWithBalance, earned: stats.earned, redeemed: stats.redeemed },
      heldOn: `held on ${formatEpoch(Math.min(range.to, requestNow()), { mode: "date", timeZone: timezone })}`,
      withBalanceHref: hrefWithDates("/dashboard/wallet/balances", sp, { balance: "has" }),
      spec,
      sort,
      total,
      page: page.page,
      size: page.size,
      rows: rows.map((r) => ({
        publicId: r.publicId,
        name: r.name || r.email,
        email: r.email,
        phone: r.phone,
        balance: r.balance,
        value: money(r.value),
        earned: r.earned,
        redeemed: r.redeemed,
        last: formatEpoch(r.last, { mode: "date", timeZone: timezone }),
      })),
    };
  });

const GRANT_TYPE = { group: "Group grant", one: "One customer" } as const;

export const loadGiveCoins = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ wallet: ["read"] });
    const statsQuery = await withDefaultMonth(data);
    // A text search spans all dates, like Orders. `group` preselects the give flow, so the Group facet uses `inGroup`.
    const sp = await withListDates(data);
    const sort = parseSort<GiveSortColumn>(sp, ["when", "customer", "coins", "type", "group", "givenBy", "memo"], { column: "when", dir: "desc" });
    const search: PlainFacet[] = [{ kind: "search", fields: ["customer"] }];
    const { page } = parseFilterState(search, sp);
    const type = sp.type === "group" || sp.type === "one" ? sp.type : undefined;
    const [preset, cities, stats, { rows, total }, { timezone }, { givers, groups }] = await Promise.all([
      data.group ? findCustomerGroup(data.group) : null,
      listOrderCities(),
      giveCoinsStats(epochRange(statsQuery)),
      giveHistoryRows({ q: sp.q, type, givenBy: sp.givenBy || undefined, group: sp.inGroup || undefined, range: epochRange(sp), sort, page }),
      getAppSettings(),
      giveFilterOptions(),
    ]);
    const spec: PlainFacet[] = [
      { kind: "select", field: "givenBy", label: "Given by", options: givers.map((g) => ({ value: g.value, label: g.label ?? "Unnamed" })) },
      { kind: "select", field: "type", label: "Type", options: [{ value: "group", label: GRANT_TYPE.group }, { value: "one", label: GRANT_TYPE.one }] },
      { kind: "select", field: "inGroup", label: "Group", options: groups },
      ...search,
    ];
    return {
      groupMissing: Boolean(data.group) && !preset,
      presetGroup: preset ? { publicId: preset.publicId, count: preset.memberCount } : null,
      cities,
      maxRows: MAX_REVIEW_ROWS,
      stats: { coinsGiven: stats.coinsGiven, customersRewarded: stats.customersRewarded, grants: stats.grants, groups: stats.groups, avgCoinsPerCustomer: stats.avgCoinsPerCustomer },
      groupsHref: hrefWithDates("/dashboard/customer-groups", statsQuery),
      exportQuery: new URLSearchParams(Object.entries(data).filter((e): e is [string, string] => !!e[1])).toString(),
      spec,
      sort,
      total,
      page: page.page,
      size: page.size,
      rows: rows.map((r) => ({
        publicId: r.publicId,
        when: formatEpoch(r.createdAt, { mode: "datetime", timeZone: timezone }),
        customer: r.customer,
        customerPublicId: r.customerPublicId,
        coins: r.coins,
        type: GRANT_TYPE[r.type],
        group: r.group,
        groupPublicId: r.groupPublicId,
        // Grants saved before 2026-10-28 never recorded who gave them.
        givenBy: r.givenBy ?? "Not recorded",
        memo: r.memo,
      })),
    };
  });

export const loadReferrals = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ wallet: ["read"] });
    const statuses = Object.keys(REFERRAL_STATUS) as ReferralFriendStatus[];
    const spec: PlainFacet[] = [
      { kind: "select", field: "status", label: "Status", options: statuses.map((s) => ({ value: s, label: REFERRAL_STATUS[s].label })) },
      { kind: "search", fields: ["referrer", "friend"] },
    ];
    const { page } = parseFilterState(spec, data);
    const status = statuses.find((s) => s === data.status);
    const [settings, stats, { rows, total }] = await Promise.all([
      getReferralSettings(),
      referralStats(),
      listReferrals({ status, search: data.q, page: page.page, pageSize: page.size }),
    ]);
    return {
      settings,
      stats: { total: stats.total, rewarded: stats.rewarded, waiting: stats.waiting, referrerCoins: stats.referrerCoins, friendCoins: stats.friendCoins },
      spec,
      rows,
      total,
      page: page.page,
      size: page.size,
    };
  });

export const loadWalletSettings = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ wallet: ["read"] });
  const [latestRate, { currency }, maxWalletBalance, earnPct, maxCoinPct, maxRedeemPct] = await Promise.all([
    latestCoinRateValue(),
    getAppSettings(),
    getMaxWalletBalance(),
    getCoinEarnPct(),
    getMaxCoinPctOfSubtotal(),
    getMaxCoinRedeemPctOfBalance(),
  ]);
  return { latestRate, currency, maxWalletBalance, earnPct, maxCoinPct, maxRedeemPct };
});
