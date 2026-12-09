import type { ReactNode } from "react";
import Link from "@/lib/web/link";
import { AnalyticsIntro } from "@/components/dashboard/analytics/analytics-intro";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { DivergingBarChart, WaterfallChart } from "@/components/dashboard/analytics/charts";
import { ManualRefresh } from "@/components/dashboard/analytics/manual-refresh";
import { Alert, AlertDescription } from "@/components/reui/alert";
import type { profitabilityCards, profitabilityCosts, profitabilityNav, profitabilityOrderWeeks, profitabilityTrend } from "@/lib/analytics/pages/profitability.page-data";
import type { Grain } from "@/lib/analytics/profitability";
import { DayCards } from "./day-cards";
import { GrainNav } from "./grain-nav";
import { OrderWeeksTable } from "./order-weeks-table";

type Loaded<F extends (...args: never[]) => unknown> = Awaited<ReturnType<F>>;
type Slot = "nav" | "assumptions" | "headline" | "migrated" | "unrated" | "cards" | "trend" | "costs" | "orderWeeks";

const PERIOD = { daily: "day", weekly: "week", monthly: "month" } as const;
const CARDS_TITLE = { daily: "Day by day", weekly: "Week by week", monthly: "Month by month" } as const;

export function ProfitabilityFrame({ grain, nav, assumptions, headline, migrated, unrated, cards, trend, costs, orderWeeks }: Record<Slot, ReactNode> & { grain: Grain }) {
  return (
    <div className="flex flex-col gap-6">
      <AnalyticsIntro description="Earned revenue minus variable and allocated costs under your assumptions." action={nav} />

      {assumptions}
      {headline}
      {migrated}
      {unrated}

      <ChartCard
        title={CARDS_TITLE[grain]}
        subtitle="Each day: revenue, costs and profit" info="Revenue is allocated to the day the tiffin went out, not the day the customer paid. Open a day for each order's price / tiffin, food, driver and contribution. Monthly marketing and salaries stay on the day total. Each column is shaded on its own scale; weekends and days without deliveries are muted."
      >
        {cards}
      </ChartCard>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-5">
        <ChartCard title={`Profit by ${PERIOD[grain]}`} subtitle="Earned revenue minus costs, not cash" info="Earned revenue minus variable and allocated costs. Not cash collected. Green above zero, red below.">
          {trend}
        </ChartCard>
        <ChartCard title="Where the money goes" subtitle="List price, discounts, revenue, then each cost down to net profit" info="List price of the paid tiffins delivered in this range, less plan and other discounts and coupons, gives revenue earned. Then free tiffins, food, driver, marketing, salaries and other costs come off, ending at net profit.">
          {costs}
        </ChartCard>
      </div>

      <ChartCard
        title="Orders by week"
        subtitle="Each order's revenue, food and driver cost. Pick a delivery week."
        info="Revenue is the order's earned share per delivered tiffin, the same as above. Food comes from Catalog → Cost rates; driver from the per-tiffin assumption. Marketing and salaries stay in the page totals, not on orders. Losing orders are listed first."
      >
        {orderWeeks}
      </ChartCard>
    </div>
  );
}

export function NavView({ data }: { data: Loaded<typeof profitabilityNav> }) {
  return <GrainNav {...data} aside={<ManualRefresh />} />;
}

export function MigratedView({ text }: { text: string | null }) {
  return text ? <p className="text-muted-foreground text-xs">{text}</p> : null;
}

export function UnratedView({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Alert variant="info">
      <AlertDescription>
        {text}
        <Link href="/dashboard/catalog/cost-rates" prefetch={false} className="underline underline-offset-4">
          Set cost rates
        </Link>
      </AlertDescription>
    </Alert>
  );
}

export function CardsView({ data }: { data: Loaded<typeof profitabilityCards> }) {
  return <DayCards {...data} />;
}

export function ProfitTrendView({ data }: { data: Loaded<typeof profitabilityTrend> }) {
  return <DivergingBarChart data={data} xKey="period" tipKey="tip" yKey="profit" label="Profit" format="currency" />;
}

export function CostsView({ data }: { data: Loaded<typeof profitabilityCosts> }) {
  return <WaterfallChart format="currency" {...data} />;
}

export function OrderWeeksView({ data }: { data: Loaded<typeof profitabilityOrderWeeks> }) {
  return <OrderWeeksTable {...data} />;
}
