import { Suspense } from "react";
import { after } from "next/server";
import { TabsSkeleton } from "@/components/kit/skeleton-parts";
import { CouponsSectionSkeleton } from "@/components/customer/home/coupons-section";
import { BillsList, BillsListSkeleton } from "@/components/customer/wallet/bills-list";
import { CouponHistorySkeleton, CouponStatsSkeleton } from "@/components/customer/wallet/coupon-history";
import { FinanceStats, FinanceStatsSkeleton } from "@/components/customer/wallet/finance-stats";
import { parseFinancesTab } from "@/components/customer/wallet/finances-tab";
import { FinancesTabs } from "@/components/customer/wallet/finances-tabs";
import { TransactionsList, TransactionsListSkeleton } from "@/components/customer/wallet/transactions-list";
import { CoinsPanelSkeleton } from "@/components/customer/wallet/wallet-log";
import { CoinsPanelView, CouponsPanelView, WalletPageView } from "@/components/customer/wallet/wallet-page-view";
import { requireCustomerIdOrRedirect } from "@/lib/account/customer";
import { billsTabData, coinsTabData, couponsTabData, transactionsTabData, walletStatsData } from "@/lib/wallet/wallet.page-data";

type SearchParams = Promise<Record<string, string | undefined>>;
type Panel = { userId: bigint; searchParams: SearchParams };

export default async function MyWalletPage({ searchParams }: { searchParams: SearchParams }) {
  const userId = await requireCustomerIdOrRedirect();
  const tab = parseFinancesTab((await searchParams).tab);

  return (
    <WalletPageView
      stats={
        <Suspense fallback={<FinanceStatsSkeleton />}>
          <StatsData userId={userId} />
        </Suspense>
      }
      tabs={
        <Suspense fallback={<TabsSkeleton />}>
          <FinancesTabs active={tab} />
        </Suspense>
      }
      panel={
        <>
          {tab === "coins" ? (
            <Suspense fallback={<CoinsPanelSkeleton />}>
              <CoinsPanel userId={userId} searchParams={searchParams} />
            </Suspense>
          ) : null}

          {tab === "coupons" ? (
            <Suspense
              fallback={
                <div className="space-y-6">
                  <CouponStatsSkeleton />
                  <CouponsSectionSkeleton />
                  <CouponHistorySkeleton />
                </div>
              }
            >
              <CouponsPanel userId={userId} searchParams={searchParams} />
            </Suspense>
          ) : null}

          {tab === "bills" ? (
            <Suspense fallback={<BillsListSkeleton />}>
              <BillsPanel userId={userId} searchParams={searchParams} />
            </Suspense>
          ) : null}

          {tab === "transactions" ? (
            <Suspense fallback={<TransactionsListSkeleton />}>
              <TransactionsPanel userId={userId} searchParams={searchParams} />
            </Suspense>
          ) : null}
        </>
      }
    />
  );
}

async function CoinsPanel({ userId, searchParams }: Panel) {
  return <CoinsPanelView data={await coinsTabData(userId, await searchParams)} />;
}

async function BillsPanel({ userId, searchParams }: Panel) {
  const { data, settle } = await billsTabData(userId, await searchParams);
  // Settle card payments the webhook may have missed, once the response is on its way.
  after(settle);
  return <BillsList {...data} />;
}

async function TransactionsPanel({ userId, searchParams }: Panel) {
  return <TransactionsList {...await transactionsTabData(userId, await searchParams)} />;
}

async function CouponsPanel({ userId, searchParams }: Panel) {
  return <CouponsPanelView data={await couponsTabData(userId, await searchParams)} />;
}

async function StatsData({ userId }: { userId: bigint }) {
  return <FinanceStats {...await walletStatsData(userId)} />;
}
