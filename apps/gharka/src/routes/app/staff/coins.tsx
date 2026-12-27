import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { Input } from "@foundry/ui/admin/input";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { CoinsIcon } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Choice, Field } from "../../../components/customers/forms";
import { LINK } from "../../../components/link-class";
import { listSearch } from "../../../components/page/paging";
import { StatCards } from "../../../components/page/stat";
import { dateTime } from "../../../components/payments/format";
import { PageHeader } from "../../../components/shell/page-header";
import { coinBalancesFn, coinLedgerFn, coinSettingsFn, giveCoinsFn, referralListFn, saveCoinSettingsFn } from "../../../lib/coins/coins.fns";
import type { CoinSettings } from "../../../lib/coins/schemas";
import { COIN_PAGE, type CoinBalanceRow, type CoinEntryRow, type ReferralRow } from "../../../lib/coins/service";
import { customersFn } from "../../../lib/customers/customers.fns";
import type { CustomerRow } from "../../../lib/customers/service";
import { errorText } from "../../../lib/error-copy";
import { formatAed } from "../../../lib/plan-builder";

const COIN_TABS = ["ledger", "balances", "give", "referrals", "settings"] as const;
type CoinTab = (typeof COIN_TABS)[number];
type Search = { tab?: CoinTab; q?: string; page?: number };

const TAB_LABEL: Record<CoinTab, string> = {
  ledger: "Ledger",
  balances: "Balances",
  give: "Give coins",
  referrals: "Referrals",
  settings: "Settings",
};

const KIND_LABEL: Record<string, string> = {
  earn: "Earned from order",
  ref_referrer: "Referral reward (referrer)",
  ref_friend: "Referral reward (friend)",
  spend: "Spent on order",
  give: "Given by staff",
  take: "Taken by staff",
  earn_back: "Order earn reversed",
  ref_referrer_back: "Referrer reward reversed",
  ref_friend_back: "Friend reward reversed",
  spend_back: "Spent coins returned",
};

const DIRECTIONS = [
  { value: "give", label: "Give coins" },
  { value: "take", label: "Take coins" },
] as const;

export const Route = createFileRoute("/app/staff/coins")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...listSearch(s),
    tab: COIN_TABS.find((t) => t === s.tab),
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const tab: CoinTab = deps.tab ?? "ledger";
    const listInput = { q: deps.q, page: deps.page ?? 1 };
    const [settings, ledger, balances, referrals] = await Promise.all([
      coinSettingsFn(),
      tab === "ledger" ? coinLedgerFn({ data: listInput }) : Promise.resolve(null),
      tab === "balances" ? coinBalancesFn({ data: listInput }) : Promise.resolve(null),
      tab === "referrals" ? referralListFn({ data: listInput }) : Promise.resolve(null),
    ]);
    if (!settings) return null;
    return { tab, settings, ledger, balances, referrals };
  },
  pendingComponent: () => (
    <>
      <PageHeader title="Coins" crumbs={[{ label: "Coins" }]} />
      <CoinsHead />
      <PageLoading layout="form" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CoinsPage,
});

function CoinsHead({ canGive }: { canGive?: boolean }) {
  const tabs = COIN_TABS.filter((t) => t !== "give" || canGive).map((t) => ({ value: t, label: TAB_LABEL[t] }));
  return <SearchTabs param="tab" reset={["page", "q"]} tabs={tabs} />;
}

function SearchBar({ placeholder }: { placeholder: string }) {
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  return <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder={placeholder} />} />;
}

function CoinsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  if (!data) return <DeniedState />;
  if (data.tab === "give" && !data.settings.canGive) return <DeniedState />;

  return (
    <>
      <PageHeader title="Coins" crumbs={[{ label: "Coins" }]} />
      <CoinsHead canGive={data.settings.canGive} />
      {data.tab === "ledger" ? (
        data.ledger ? (
          <LedgerTab data={data.ledger} hasQuery={Boolean(search.q)} />
        ) : (
          <DeniedState />
        )
      ) : null}
      {data.tab === "balances" ? (
        data.balances ? (
          <BalancesTab data={data.balances} coinValueFils={data.settings.coinValueFils} hasQuery={Boolean(search.q)} />
        ) : (
          <DeniedState />
        )
      ) : null}
      {data.tab === "give" ? <GiveCoinsTab /> : null}
      {data.tab === "referrals" ? (
        data.referrals ? (
          <ReferralsTab data={data.referrals} hasQuery={Boolean(search.q)} />
        ) : (
          <DeniedState />
        )
      ) : null}
      {data.tab === "settings" ? (
        <SettingsTab
          key={`${data.settings.coinValueFils}-${data.settings.coinEarnPct}-${data.settings.coinMaxPct}-${data.settings.referrerCoins}-${data.settings.friendCoins}-${data.settings.maxPerReferrer ?? "none"}`}
          settings={data.settings}
          canSave={data.settings.canSave}
        />
      ) : null}
    </>
  );
}

function LedgerTab({ data, hasQuery }: { data: { rows: CoinEntryRow[]; page: number; pages: number }; hasQuery: boolean }) {
  return (
    <>
      <SearchBar placeholder="Search customer, phone or order" />
      <Panel>
        <ResourceTable
          label="Coin ledger"
          rows={data.rows}
          offset={(data.page - 1) * COIN_PAGE}
          rowKey={(e) => e.id}
          rowLabel={(e) => `${e.customerName}, ${e.coins > 0 ? `+${e.coins}` : e.coins} coins`}
          empty={
            hasQuery ? (
              "No coin entry matches that search."
            ) : (
              <EmptyState icon={CoinsIcon} title="No coin entries yet" description="Coin earnings, referrals, spending and staff changes show up here." />
            )
          }
          columns={[
            { header: "Date", kind: "time", cell: (e) => dateTime.format(e.createdAt) },
            {
              header: "Customer",
              kind: "name",
              cell: (e) => (
                <ConsoleLink to={`/app/staff/customers/${e.customerId}`} className={LINK}>
                  {e.customerName}
                </ConsoleLink>
              ),
            },
            {
              header: "Coins",
              numeric: true,
              cell: (e) => <span className="font-mono tabular-nums">{e.coins > 0 ? `+${e.coins}` : String(e.coins)}</span>,
            },
            { header: "Kind", cell: (e) => KIND_LABEL[e.kind] ?? e.kind },
            { header: "Note", secondary: true, cell: (e) => <span className="whitespace-normal">{e.note ?? "-"}</span> },
            {
              header: "Order",
              secondary: true,
              cell: (e) =>
                e.orderId ? (
                  <ConsoleLink to={`/app/staff/orders/${e.orderId}`} className={LINK}>
                    View order
                  </ConsoleLink>
                ) : (
                  "-"
                ),
            },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
    </>
  );
}

function BalancesTab({
  data,
  coinValueFils,
  hasQuery,
}: {
  data: { rows: CoinBalanceRow[]; page: number; pages: number; totalCoins: number };
  coinValueFils: number;
  hasQuery: boolean;
}) {
  return (
    <>
      <div className="px-4 pb-4">
        <StatCards
          items={[
            {
              label: "Total coins",
              value: data.totalCoins.toLocaleString("en-US"),
              hint: `${formatAed((data.totalCoins * coinValueFils) / 100)} value across all customers`,
            },
          ]}
        />
      </div>
      <SearchBar placeholder="Search customer or phone" />
      <Panel>
        <ResourceTable
          label="Coin balances"
          rows={data.rows}
          offset={(data.page - 1) * COIN_PAGE}
          rowKey={(b) => b.customerId}
          rowLabel={(b) => b.customerName}
          rowHref={(b) => ({ to: `/app/staff/customers/${b.customerId}` })}
          empty={
            hasQuery ? (
              "No customer matches that search."
            ) : (
              <EmptyState icon={CoinsIcon} title="No coin balances yet" description="Customers appear here once they have a coin movement." />
            )
          }
          columns={[
            { header: "Customer", kind: "name", cell: (b) => b.customerName },
            { header: "Phone", secondary: true, cell: (b) => b.phone ?? "-" },
            { header: "Balance", numeric: true, cell: (b) => <span className="font-mono tabular-nums">{b.balance.toLocaleString("en-US")}</span> },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
    </>
  );
}

function GiveCoinsTab() {
  const router = useRouter();
  const [customerSearch, setCustomerSearch] = useState("");
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [moreCustomers, setMoreCustomers] = useState(false);
  const [loadingCustomers, setLoadingCustomers] = useState(true);
  const [customersDenied, setCustomersDenied] = useState(false);
  const [selected, setSelected] = useState<CustomerRow | null>(null);
  const [manualCustomerId, setManualCustomerId] = useState("");
  const [direction, setDirection] = useState<"give" | "take">("give");
  const [coins, setCoins] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    setLoadingCustomers(true);
    const delay = customerSearch.trim() ? 200 : 0;
    const timer = setTimeout(() => {
      customersFn({ data: { q: customerSearch.trim() || undefined, sort: "name", page: 1 } })
        .then((res) => {
          if (!active) return;
          if (!res) {
            setCustomersDenied(true);
            setCustomers([]);
            setMoreCustomers(false);
            return;
          }
          setCustomersDenied(false);
          setCustomers(res.rows);
          setMoreCustomers(res.pages > 1);
        })
        .catch(() => {
          if (!active) return;
          setCustomers([]);
          setMoreCustomers(false);
        })
        .finally(() => {
          if (active) setLoadingCustomers(false);
        });
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [customerSearch]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const customerId = customersDenied ? manualCustomerId.trim() : (selected?.id ?? "");
    if (!customerId) return setError("Pick a customer.");
    const amount = Number(coins);
    if (!Number.isInteger(amount) || amount < 1) return setError("Enter a whole number of coins.");
    const reason = note.trim();
    if (!reason) return setError("Enter a reason.");

    setPending(true);
    try {
      const res = await giveCoinsFn({ data: { customerId, direction, coins: amount, note: reason } });
      if (!res.ok) {
        const message =
          res.code === "insufficient"
            ? "That customer does not have enough coins."
            : res.code === "not_found"
              ? "Customer not found."
              : errorText(new Error(res.code));
        return setError(message);
      }
      const who = selected?.name ?? customerId;
      toast.success(direction === "give" ? "Coins given" : "Coins taken", { description: `${who} · ${amount} coins` });
      setCoins("");
      setNote("");
      setSelected(null);
      setManualCustomerId("");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="px-4 pb-8">
      <SettingsCard
        title="Give coins"
        description="Add coins to a customer or take them back. Taking coins cannot push a balance below zero."
        footer={<FormError error={error} />}
        action={
          <Button type="submit" disabled={pending}>
            {pending ? "Saving..." : direction === "give" ? "Give coins" : "Take coins"}
          </Button>
        }
      >
        <div className="grid gap-4">
          {customersDenied ? (
            <Field id="coin-customer-id" label="Customer ID">
              <Input id="coin-customer-id" required value={manualCustomerId} onChange={(e) => setManualCustomerId(e.target.value)} placeholder="cus_..." />
            </Field>
          ) : (
            <Field id="coin-customer-search" label="Customer">
              {selected ? (
                <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{selected.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{[selected.phone, selected.email].filter(Boolean).join(" · ") || "No phone or email"}</p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => setSelected(null)}>
                    Change
                  </Button>
                </div>
              ) : (
                <div className="grid gap-2">
                  <Input
                    id="coin-customer-search"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search customer by name, phone or email"
                  />
                  {loadingCustomers ? (
                    <p className="text-xs text-muted-foreground">Loading customers...</p>
                  ) : customers.length ? (
                    <>
                      <ul className="max-h-52 divide-y overflow-y-auto rounded-md border">
                        {customers.map((c) => (
                          <li key={c.id}>
                            <button
                              type="button"
                              onClick={() => setSelected(c)}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:bg-muted"
                            >
                              <span className="truncate font-medium">{c.name}</span>
                              <span className="shrink-0 text-xs text-muted-foreground">{c.phone ?? c.email ?? ""}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      {moreCustomers ? <p className="text-xs text-muted-foreground">Showing first 25 matches. Search to narrow down.</p> : null}
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">No matching customers.</p>
                  )}
                </div>
              )}
            </Field>
          )}
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <Field id="coin-direction" label="Action">
              <Choice id="coin-direction" value={direction} onChange={setDirection} placeholder="Action" options={DIRECTIONS} />
            </Field>
            <Field id="coin-amount" label="Coins">
              <Input
                id="coin-amount"
                type="number"
                inputMode="numeric"
                min={1}
                max={1000000}
                step={1}
                required
                value={coins}
                onChange={(e) => setCoins(e.target.value)}
                placeholder="50"
              />
            </Field>
          </div>
          <Field id="coin-note" label="Reason">
            <Textarea id="coin-note" required maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Goodwill for late delivery" />
          </Field>
        </div>
      </SettingsCard>
    </form>
  );
}

function ReferralBadge({ status }: { status: string }) {
  if (status === "rewarded") return <Badge variant="secondary">Rewarded</Badge>;
  if (status === "reversed") return <Badge variant="destructive">Reversed</Badge>;
  return <Badge variant="outline">Joined</Badge>;
}

function ReferralsTab({ data, hasQuery }: { data: { rows: ReferralRow[]; page: number; pages: number }; hasQuery: boolean }) {
  return (
    <>
      <SearchBar placeholder="Search referrer or friend" />
      <Panel>
        <ResourceTable
          label="Referrals"
          rows={data.rows}
          offset={(data.page - 1) * COIN_PAGE}
          rowKey={(r) => r.id}
          rowLabel={(r) => `${r.referrerName} referred ${r.friendName}`}
          empty={
            hasQuery ? (
              "No referral matches that search."
            ) : (
              <EmptyState icon={CoinsIcon} title="No referrals yet" description="Referrals appear here when a customer joins through a share link." />
            )
          }
          columns={[
            {
              header: "Referrer",
              kind: "name",
              cell: (r) => (
                <ConsoleLink to={`/app/staff/customers/${r.referrerCustomerId}`} className={LINK}>
                  {r.referrerName}
                </ConsoleLink>
              ),
            },
            {
              header: "Friend",
              cell: (r) => (
                <ConsoleLink to={`/app/staff/customers/${r.friendCustomerId}`} className={LINK}>
                  {r.friendName}
                </ConsoleLink>
              ),
            },
            { header: "Status", cell: (r) => <ReferralBadge status={r.status} /> },
            {
              header: "Coins to each",
              cell: (r) => (r.status === "joined" ? "-" : `Referrer ${r.referrerCoins}, friend ${r.friendCoins}`),
            },
            {
              header: "Order",
              secondary: true,
              cell: (r) =>
                r.orderId ? (
                  <ConsoleLink to={`/app/staff/orders/${r.orderId}`} className={LINK}>
                    View order
                  </ConsoleLink>
                ) : (
                  "-"
                ),
            },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
    </>
  );
}

function SettingsTab({ settings, canSave }: { settings: CoinSettings; canSave: boolean }) {
  const router = useRouter();
  const [coinValueFils, setCoinValueFils] = useState(String(settings.coinValueFils));
  const [coinEarnPct, setCoinEarnPct] = useState(String(settings.coinEarnPct));
  const [coinMaxPct, setCoinMaxPct] = useState(String(settings.coinMaxPct));
  const [referrerCoins, setReferrerCoins] = useState(String(settings.referrerCoins));
  const [friendCoins, setFriendCoins] = useState(String(settings.friendCoins));
  const [maxPerReferrer, setMaxPerReferrer] = useState(settings.maxPerReferrer === null ? "" : String(settings.maxPerReferrer));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const fils = Number(coinValueFils);
  const coinValueHint = Number.isFinite(fils) && fils > 0 ? `1 coin = ${formatAed(fils / 100)}` : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await saveCoinSettingsFn({
        data: {
          coinValueFils: Number(coinValueFils),
          coinEarnPct: Number(coinEarnPct),
          coinMaxPct: Number(coinMaxPct),
          referrerCoins: Number(referrerCoins),
          friendCoins: Number(friendCoins),
          maxPerReferrer: maxPerReferrer.trim() === "" ? null : Number(maxPerReferrer),
        },
      });
      if (!res.ok) return setError(errorText(new Error(res.code)));
      toast.success("Coin settings saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="px-4 pb-8">
      <SettingsCard
        title="Coin settings"
        description="Everything is off while earn percent and both referral values are 0."
        footer={<FormError error={error} />}
        action={
          canSave ? (
            <Button type="submit" disabled={pending}>
              {pending ? "Saving..." : "Save"}
            </Button>
          ) : undefined
        }
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field id="set-coin-fils" label="Coin value (fils)">
            <Input
              id="set-coin-fils"
              type="number"
              inputMode="numeric"
              min={1}
              max={10000}
              step={1}
              required
              disabled={!canSave}
              value={coinValueFils}
              onChange={(e) => setCoinValueFils(e.target.value)}
            />
            {coinValueHint ? <p className="text-xs text-muted-foreground">{coinValueHint}</p> : null}
          </Field>
          <Field id="set-earn-pct" label="Earn percent">
            <Input
              id="set-earn-pct"
              type="number"
              inputMode="decimal"
              min={0}
              max={100}
              step="0.01"
              required
              disabled={!canSave}
              value={coinEarnPct}
              onChange={(e) => setCoinEarnPct(e.target.value)}
            />
          </Field>
          <Field id="set-max-pct" label="Max percent of an order (0 to 99)">
            <Input
              id="set-max-pct"
              type="number"
              inputMode="numeric"
              min={0}
              max={99}
              step={1}
              required
              disabled={!canSave}
              value={coinMaxPct}
              onChange={(e) => setCoinMaxPct(e.target.value)}
            />
          </Field>
          <Field id="set-ref-coins" label="Referrer coins">
            <Input
              id="set-ref-coins"
              type="number"
              inputMode="numeric"
              min={0}
              max={1000000}
              step={1}
              required
              disabled={!canSave}
              value={referrerCoins}
              onChange={(e) => setReferrerCoins(e.target.value)}
            />
          </Field>
          <Field id="set-friend-coins" label="Friend coins">
            <Input
              id="set-friend-coins"
              type="number"
              inputMode="numeric"
              min={0}
              max={1000000}
              step={1}
              required
              disabled={!canSave}
              value={friendCoins}
              onChange={(e) => setFriendCoins(e.target.value)}
            />
          </Field>
          <Field id="set-max-ref" label="Max referrals per referrer">
            <Input
              id="set-max-ref"
              type="number"
              inputMode="numeric"
              min={0}
              max={1000000}
              step={1}
              placeholder="No limit"
              disabled={!canSave}
              value={maxPerReferrer}
              onChange={(e) => setMaxPerReferrer(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Leave empty for no limit.</p>
          </Field>
        </div>
      </SettingsCard>
    </form>
  );
}
