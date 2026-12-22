import Link from "@/lib/web/link";
import { CalendarDaysIcon, CircleAlertIcon, CreditCardIcon, LifeBuoyIcon, RefreshCwIcon, RouteIcon, UtensilsCrossedIcon, type LucideIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { Badge } from "@/components/reui/badge";
import { PushDayButton } from "./push-day-button";
import { VerifyPaymentButton } from "./verify-payment-button";
import type { ActionLine } from "@/lib/overview/overview-core";
import type { OverviewData } from "@/lib/overview/overview-core";

const ICONS: Record<ActionLine["kind"], LucideIcon> = {
  payment: CreditCardIcon,
  route: RouteIcon,
  menu: CalendarDaysIcon,
  missed: CircleAlertIcon,
  renewal: RefreshCwIcon,
  "meal-fill": UtensilsCrossedIcon,
  ticket: LifeBuoyIcon,
};

const go = (href: string, text: string) => (
  <Button size="sm" variant="outline" render={<Link href={href} />}>{text}</Button>
);

function action({ verify, push, link }: ActionLine) {
  if (push) return <PushDayButton date={push.date} dayLabel={push.dayLabel} stops={push.stops} label="Push" />;
  if (verify) {
    return (
      <div className="flex items-center gap-2">
        <VerifyPaymentButton who={verify.who} label="Verify oldest" payment={verify.payment} />
        {link ? go(link.href, link.text) : null}
      </div>
    );
  }
  return link ? go(link.href, link.text) : null;
}

export function NeedsActionCardView({ data }: { data: Awaited<ReturnType<OverviewData["needsActionData"]>> }) {
  if (!data) return null;
  const { lines } = data;
  const open = lines.filter((l) => (l.count ?? 0) > 0).length;
  return (
    <ChartCard title="Needs action" subtitle={open === 0 ? "Nothing is waiting" : `${open} of ${lines.length} areas have work, worst first`}>
      <ul className="flex flex-col divide-y">
        {lines.map((l) => {
          const clear = l.count === 0;
          const Icon = ICONS[l.kind];
          return (
            <li key={l.key} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <Icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{l.bare ? l.label : l.count == null ? `? ${l.label}` : `${l.count} ${l.label}`}</div>
                <div className="text-muted-foreground truncate text-xs">{l.count == null ? "count unavailable" : l.sub}</div>
              </div>
              {clear ? (
                <Badge variant="success-light" className="[--ui-badge-tone:var(--ok)]">clear</Badge>
              ) : (
                action(l)
              )}
            </li>
          );
        })}
      </ul>
    </ChartCard>
  );
}
