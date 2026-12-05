import { requireCustomerIdOrRedirect } from "@/lib/account/customer";
import Link from "next/link";
import { UtensilsCrossed } from "lucide-react";
import { zonedDateIso } from "@foundry/commons";
import { browsePublishedWeek, type WeekScope } from "@/lib/menu/browse-published-week";
import { buildCustomerWeek, dietLegend, foldPicks, initialDay, planOf, popularSince, weekEnd } from "@/lib/menu/customer-week";
import { menuService } from "@/lib/menu/menu.service";
import { getAppSettings } from "@/lib/settings";
import { myDeliveries } from "@/lib/deliveries/customer-deliveries.service";
import { EmptyState, PageHeader } from "@/components/kit";
import { buttonClass } from "@/components/kit/button-class";
import { cn, FONT, FOCUS } from "@/components/kit/cn";
import { formatDateOnly } from "@/lib/format/datetime";
import { WeeklyMenu } from "@/components/customer/meals/weekly-menu";
import { currentMode } from "@/lib/mode/current-mode";
import { customerFoodCategory } from "@/lib/mode/customer-modes";
import { requestNow } from "@/lib/dates/request-now";

export default async function MenuPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const userId = await requireCustomerIdOrRedirect();

  const { timezone } = await getAppSettings();
  const now = requestNow();
  // Today is fixed here in the app timezone, so the client never reads the clock for it.
  const today = zonedDateIso(now, timezone);
  const want = (await searchParams).week === "next" ? "next" : "this";
  const mode = await currentMode(userId);
  // The mode picks the template; the customer's own category within it picks the menu (a Jain customer sees Jain).
  const { week, scope, scopes } = await browsePublishedWeek(now, timezone, want, await customerFoodCategory(userId, mode));

  if (!week) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader eyebrow="Menu" title="Weekly" accent="menu." />
        <EmptyState
          icon={<UtensilsCrossed className="size-6" />}
          title="No menu released yet"
          body="The kitchen publishes each week's dishes ahead of time. Check back soon."
          action={<Link href="/me" className={buttonClass({ pill: true })}>Back to deliveries</Link>}
        />
      </div>
    );
  }

  const [mine, picks] = await Promise.all([
    myDeliveries(userId, week.weekStart, weekEnd(week.weekStart), mode),
    menuService.dishPickCounts(popularSince(week.weekStart), mode).then(foldPicks),
  ]);
  const plan = planOf(mine);
  const days = buildCustomerWeek(week, mine, today, now, null, picks, week.ordering);
  const planDays = plan ? buildCustomerWeek(week, mine, today, now, plan, picks, week.ordering) : null;
  const range = `${formatDateOnly(week.weekStart, { mode: "short" })} to ${formatDateOnly(weekEnd(week.weekStart), { mode: "short" })}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={scope === "next" ? "Next week" : "This week"}
        title="Weekly"
        accent="menu."
        subtitle={range}
        action={scopes.length > 1 ? <WeekSwitch value={scope} /> : undefined}
      />
      {week.ordering === "quantity" && <Link href="/me/deliveries" className={buttonClass({ pill: true, className: "w-full sm:w-fit" })}>Choose meals</Link>}
      <WeeklyMenu key={week.weekStart} days={days} plan={plan && planDays ? { name: plan, days: planDays } : null} legend={dietLegend(week.items)} initial={initialDay(days, today)} today={today} />
    </div>
  );
}

const WEEKS: { id: WeekScope; label: string; href: string }[] = [
  { id: "this", label: "This week", href: "/me/menu" },
  { id: "next", label: "Next week", href: "/me/menu?week=next" },
];

// Shown only once next week is released. Links, not a client toggle: each week is its own server render.
function WeekSwitch({ value }: { value: WeekScope }) {
  return (
    <nav aria-label="Menu week" className={cn(FONT, "flex gap-1 rounded-full bg-muted p-1")}>
      {WEEKS.map((w) => (
        <Link
          key={w.id}
          href={w.href}
          prefetch
          replace
          aria-current={w.id === value ? "page" : undefined}
          className={cn(
            FOCUS,
            "inline-flex min-h-10 items-center rounded-full px-3.5 text-sm font-semibold whitespace-nowrap [touch-action:manipulation] transition-colors duration-150 motion-reduce:transition-none",
            w.id === value
              ? "bg-foreground text-background"
              : "text-[var(--muted-foreground)] hover:bg-card hover:text-foreground",
          )}
        >
          {w.label}
        </Link>
      ))}
    </nav>
  );
}
