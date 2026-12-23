import type { ReactNode } from "react";
import { PageHeader } from "@/components/kit";
import { CouponsSection } from "@/components/customer/home/coupons-section";
import { CouponHistory, CouponStats } from "@/components/customer/wallet/coupon-history";
import { WalletHero } from "@/components/customer/wallet/wallet-hero";
import { WalletLog } from "@/components/customer/wallet/wallet-log";
import type { coinsTabDataD1 as coinsTabData, couponsTabDataD1 as couponsTabData } from "@/lib/wallet/wallet.page-data.d1";

export function CoinsPanelView({ data }: { data: Awaited<ReturnType<typeof coinsTabData>> }) {
  return (
    <div className="space-y-4">
      <WalletHero {...data.hero} />
      <WalletLog {...data.ledger} />
    </div>
  );
}

export function CouponsPanelView({ data: { currency, available, saved, history } }: { data: Awaited<ReturnType<typeof couponsTabData>> }) {
  return (
    <div className="space-y-6">
      <CouponStats available={available.length} saved={saved} currency={currency} />
      <CouponsSection coupons={available} />
      <CouponHistory {...history} currency={currency} />
    </div>
  );
}

export function WalletPageView({ stats, tabs, panel }: { stats: ReactNode; tabs: ReactNode; panel: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <PageHeader eyebrow="Account" title="Your" accent="finances." subtitle="Coins, bills, and money transactions in one place." />
      {stats}
      {tabs}
      {panel}
    </div>
  );
}
