import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { PiggyBank, Wallet } from "lucide-react";
import { CARD, PAGE } from "../../components/home/parts";
import { CoinsPanel } from "../../components/subscribe/coins-panel";
import { CustomerShell } from "../../components/subscribe/customer-shell";
import { Bills, Transactions } from "../../components/subscribe/finances/lists";
import { IconTile } from "../../components/subscribe/icon-tile";
import { getShell } from "../../lib/auth/shell.fns";
import { myCoinsFn } from "../../lib/coins/coins.fns";
import { formatAed } from "../../lib/plan-builder";
import { getSiteUrls } from "../../lib/site.fns";
import { myFinancesFn } from "../../lib/subscribe/finances/finances.fns";
import { meFn } from "../../lib/subscribe/me.fns";
import { FinancesPending } from "../../components/subscribe/pending";

const TABS = [
  { id: "coins", label: "Coins" },
  { id: "bills", label: "Bills" },
  { id: "transactions", label: "Transactions" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export const Route = createFileRoute("/app/finances")({
  validateSearch: (s: Record<string, unknown>): { tab?: TabId } => ({ tab: TABS.find((t) => t.id === s.tab)?.id }),
  loader: async ({ location }) => {
    // The first visit is what links the account to its record, so the reads below wait for meFn; the shell check does not.
    const [shell, me] = await Promise.all([getShell(), meFn()]);
    if (!shell) throw redirect({ to: "/app/login", search: { redirect: location.href } });
    if (shell.organization) throw redirect({ to: "/app/staff" });
    if (me.state !== "ok") throw redirect({ to: "/app/home" });
    const [finances, coins, urls] = await Promise.all([myFinancesFn(), myCoinsFn(), getSiteUrls()]);
    if (!finances || !coins) throw redirect({ to: "/app/home" });
    return { me, finances, coins, ...urls };
  },
  head: () => ({ meta: [{ title: "Finances - Gharka" }, { name: "robots", content: "noindex" }] }),
  pendingComponent: FinancesPending,
  component: FinancesPage,
});

function FinancesPage() {
  const { me, finances, coins, publicUrl } = Route.useLoaderData();
  const tab = Route.useSearch().tab ?? "coins";
  const stats = [
    { label: "Spent", value: finances.spentAed, Icon: Wallet, tint: "plum" },
    { label: "Saved", value: finances.savedAed, Icon: PiggyBank, tint: "orange" },
  ] as const;

  return (
    <CustomerShell me={me} publicUrl={publicUrl} tab="account">
      <main data-page="app-finances" className={`${PAGE} pt-2 pb-16`}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <header>
            <p className="type-caption font-semibold uppercase tracking-[0.2em] text-brand">Account</p>
            <h1 className="type-h2 font-bold">
              Your <em className="text-brand">finances</em>
            </h1>
            <p className="type-body text-muted-foreground">Coins, bills and payments in one place.</p>
          </header>
          <dl className={cn(CARD, "grid grid-cols-2 divide-x divide-border")}>
            {stats.map(({ label, value, Icon, tint }) => (
              <div key={label} className="flex min-w-0 flex-col gap-2 p-4 sm:p-5">
                <dt className="flex items-center gap-2 type-body-s font-semibold text-muted-foreground">
                  <IconTile Icon={Icon} tint={tint} />
                  {label}
                </dt>
                <dd className="type-h3 font-bold tabular-nums">{formatAed(value)}</dd>
              </div>
            ))}
          </dl>
          <nav aria-label="Finances sections" className="flex gap-2 overflow-x-auto">
            {TABS.map((t) => (
              <Link
                key={t.id}
                to="/app/finances"
                search={{ tab: t.id }}
                replace
                resetScroll={false}
                aria-current={tab === t.id ? "page" : undefined}
                className="inline-flex h-11 shrink-0 items-center rounded-full bg-muted px-4 type-body-s font-semibold transition-colors duration-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-foreground aria-[current=page]:text-background"
              >
                {t.label}
              </Link>
            ))}
          </nav>
          {tab === "bills" ? (
            <Bills bills={finances.bills} transactions={finances.transactions} publicUrl={publicUrl} />
          ) : tab === "transactions" ? (
            <Transactions transactions={finances.transactions} publicUrl={publicUrl} />
          ) : (
            <CoinsPanel coins={coins} publicUrl={publicUrl} />
          )}
        </div>
      </main>
    </CustomerShell>
  );
}
