import Link from "next/link";
import { CoinsIcon, ReceiptIcon, WalletIcon } from "lucide-react";
import { formatMoney } from "@foundry/commons";
import { EmptyState, PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { FinancesTabs } from "@/components/customer/wallet/finances-tabs";
import type { WalletData } from "@/lib/customer/wallet.page-data";
import { formatSessionDay } from "@/lib/sessions/format";

type Of<T extends WalletData["tab"]> = Extract<WalletData, { tab: T }>;

export function WalletView(data: WalletData) {
  return (
    <PageShell>
      <PageHeader icon={WalletIcon} title="Finances" subtitle="Coins, payments, and money transactions in one place." />
      <FinancesTabs active={data.tab} />
      {data.tab === "coins" ? <CoinsPanel coins={data.coins} timezone={data.timezone} /> : null}
      {data.tab === "payments" ? <PaymentsPanel payments={data.payments} timezone={data.timezone} /> : null}
      {data.tab === "transactions" ? <TransactionsPanel transactions={data.transactions} timezone={data.timezone} /> : null}
    </PageShell>
  );
}

function CoinsPanel({ coins: wallet, timezone }: { coins: Of<"coins">["coins"]; timezone: string }) {
  if (!wallet) return <EmptyState icon={CoinsIcon} message="The coin wallet is not available right now." />;
  return (
    <div className="space-y-4">
      <SectionCard
        title={`${wallet.balance.toLocaleString()} coins`}
        subtitle={
          wallet.held
            ? `Worth ${wallet.value}. ${wallet.held.toLocaleString()} more held for an unpaid booking until it's paid.`
            : `Worth ${wallet.value}. Use them when you book.`
        }
      >
        {wallet.recent.length === 0 ? (
          <p className="text-muted-foreground text-sm">No coin activity yet.</p>
        ) : (
          <ul className="divide-border divide-y text-sm">
            {wallet.recent.map((r) => (
              <li key={r.publicId} className="flex items-center justify-between gap-3 py-2">
                <span>
                  {r.label}
                  <span className="text-muted-foreground"> · {formatSessionDay(new Date(r.when), timezone)}</span>
                </span>
                <span className="tabular-nums font-medium">
                  {r.credit ? "+" : "−"}
                  {r.coins}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

function PaymentsPanel({ payments, timezone }: { payments: Of<"payments">["payments"]; timezone: string }) {
  if (payments.length === 0) return <EmptyState icon={ReceiptIcon} message="No payments yet. Book a class to get started." />;
  return (
    <SectionCard title="Payments" subtitle="Your booking payments and claim links.">
      <ul className="divide-border divide-y text-sm">
        {payments.map((p) => {
          const claimable = p.status === "awaiting_payment" || p.status === "pending_verification";
          return (
            <li key={p.publicId} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-medium">{p.sessionTitle}</p>
                <p className="text-muted-foreground">
                  {formatSessionDay(new Date(p.createdAt), timezone)} · {p.method}
                  {p.reference ? ` · ${p.reference}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="tabular-nums font-medium">{formatMoney(Number(p.amount), p.currency)}</span>
                <Badge variant={p.status === "paid" ? "default" : "outline"}>{p.status.replaceAll("_", " ")}</Badge>
                {claimable ? <Button size="sm" variant="outline" render={<Link href={`/me/pay/${p.publicId}`} />}>Pay</Button> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

function TransactionsPanel({ transactions, timezone }: { transactions: Of<"transactions">["transactions"]; timezone: string }) {
  if (transactions.length === 0) return <EmptyState icon={ReceiptIcon} message="No money transactions yet." />;
  return (
    <SectionCard title="Transactions" subtitle="Money ledger for your bookings.">
      <ul className="divide-border divide-y text-sm">
        {transactions.map((r) => (
          <li key={r.publicId} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-medium capitalize">{r.type}</p>
              <p className="text-muted-foreground">
                {formatSessionDay(new Date(r.createdAt), timezone)}
                {r.memo ? ` · ${r.memo}` : ""}
              </p>
            </div>
            <span className="tabular-nums font-medium">
              {r.direction === "credit" ? "+" : "−"}
              {formatMoney(Number(r.amount), r.currency)}
            </span>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
