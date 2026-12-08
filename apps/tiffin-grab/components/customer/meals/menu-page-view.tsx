import Link from "next/link";
import { UtensilsCrossed } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/kit";
import { buttonClass } from "@/components/kit/button-class";
import { cn, FONT, FOCUS } from "@/components/kit/cn";
import { WeeklyMenu } from "@/components/customer/meals/weekly-menu";
import type { WeekScope } from "@/lib/menu/browse-published-week";
import type { menuPageData } from "@/lib/menu/menu.page-data";

export function MenuPageView({ data }: { data: Awaited<ReturnType<typeof menuPageData>> }) {
  if (!data.released) {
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
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={data.scope === "next" ? "Next week" : "This week"}
        title="Weekly"
        accent="menu."
        subtitle={data.range}
        action={data.switchable ? <WeekSwitch value={data.scope} /> : undefined}
      />
      <WeeklyMenu key={data.weekStart} days={data.days} plan={data.plan} legend={data.legend} initial={data.initial} today={data.today} wholeWeek={data.wholeWeek} />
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
