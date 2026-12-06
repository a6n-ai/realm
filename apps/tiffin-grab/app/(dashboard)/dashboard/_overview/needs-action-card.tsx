import type { Visible } from "@/lib/tenant/org-scope";
import Link from "next/link";
import { inStatuses, PENDING } from "@/lib/payments/status";
import { CalendarDaysIcon, CircleAlertIcon, CreditCardIcon, LifeBuoyIcon, RefreshCwIcon, RouteIcon, UtensilsCrossedIcon, type LucideIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { ChartCard } from "@/components/dashboard/analytics/chart-card";
import { Badge } from "@/components/reui/badge";
import { getOptimoRouteStatus } from "@/lib/optimoroute/config";
import { nextRoutePushStatus } from "@/lib/optimoroute/push-status";
import { getTodayCounts, listReviewPayments } from "@/lib/today/today.service";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { menuService } from "@/lib/menu/menu.service";
import { listUnfixable } from "@/lib/menu/meal-fill.service";
import { PushDayButton } from "./push-day-button";
import { VerifyPaymentButton } from "./verify-payment-button";
import { addDaysIso } from "@foundry/commons/util/dates";
import { weekStartFor } from "@/lib/menu/week";
import { formatDateOnly } from "@/lib/format/datetime";

/** `bare`: show the label alone (a yes/no item, not a count). */
type Line = { key: string; icon: LucideIcon; count: number | null; label: string; sub: string; action: React.ReactNode; bare?: boolean };

const dayLabel = (iso: string) =>
  formatDateOnly(iso, { mode: "weekdayMd" });

const go = (href: string, text: string) => (
  <Button size="sm" variant="outline" render={<Link href={href} />}>{text}</Button>
);

export type OverviewPerms = { orders: boolean; delivery: boolean; payments: boolean; tickets: boolean; menus: boolean; editMenus: boolean };

export async function NeedsActionCard({ visible, today, seesAll, perms }: { visible: Visible; today: string; seesAll: boolean; perms: OverviewPerms }) {
  const seesMenus = perms.menus;
  const [c, [oldest]] = await Promise.all([getTodayCounts(visible, today), perms.payments ? listReviewPayments(visible, 1) : Promise.resolve([])]);
  // Quick action: verify the oldest payment in place (same rule as the queue's Verify); the rest via the pill filter.
  const canVerifyOldest = oldest != null && oldest.method !== "stripe" && (inStatuses(PENDING, oldest.status));
  const lines: Line[] = [];
  if (perms.payments) lines.push(
    {
      key: "payment", icon: CreditCardIcon, count: c.byKind.payment, label: "payments to verify",
      sub: oldest ? `oldest: ${oldest.customer}` : "oldest first",
      action: (
        <div className="flex items-center gap-2">
          {canVerifyOldest ? (
            <VerifyPaymentButton
              who={oldest.customer}
              label="Verify oldest"
              payment={{ orderId: oldest.orderId, paymentId: oldest.paymentId, amount: oldest.amount, method: oldest.method, reference: oldest.reference, proofUrl: oldest.proofUrl, status: oldest.status }}
            />
          ) : null}
          {go("/dashboard?type=payment#queue", "All")}
        </div>
      ),
    },
  );
  if (seesAll) {
    const optimo = await getOptimoRouteStatus();
    const push = optimo.installed ? await nextRoutePushStatus(today).catch(() => null) : null;
    if (push) {
      const left = push.total - push.pushed;
      lines.push({
        key: "route",
        icon: RouteIcon,
        count: left,
        label: `stop${left === 1 ? "" : "s"} to push`,
        sub: `route ${dayLabel(push.date)}`,
        action: left > 0 && optimo.hasApiKey ? <PushDayButton date={push.date} dayLabel={dayLabel(push.date)} stops={push.total} label="Push" /> : go("/dashboard/dispatch", "Dispatch"),
      });
    }
  }
  // Next week's menu must be released before customers can pick; 
  if (seesMenus) {
    const categories = (await foodCategoryRef()).filter((c) => c.active);
    const weeksByCategory = await Promise.all(categories.map((c) => menuService.listWeeks(c.key)));
    categories.forEach((c, i) => {
      const weeks = weeksByCategory[i];
      // Indian always shows; a category with no week yet (a coming-soon Health plan, a new one) stays quiet.
      if (c.key !== "tiffin" && weeks.length === 0) return;
      const nextStart = addDaysIso(weekStartFor(today, c.template), 7);
      const week = weeks.find((w) => w.weekStart === nextStart);
      const released = week?.status === "released";
      const name = c.key === "tiffin" ? "Next week's menu" : `Next ${c.name} menu`;
      lines.push({
        key: c.key === "tiffin" ? "menu" : `menu-${c.key}`,
        icon: CalendarDaysIcon,
        count: released ? 0 : 1,
        label: `${name} ${released ? "released" : "not released"}`,
        bare: true,
        sub: `week of ${dayLabel(nextStart)} · ${week ? week.status : "not started"}`,
        action: week ? go(`/dashboard/menus/${week.publicId}`, "Open") : perms.editMenus ? go(c.key === "tiffin" ? "/dashboard/menus" : `/dashboard/menus?category=${encodeURIComponent(c.key)}`, "Create") : null,
      });
    });
  }
  if (perms.orders) {
    // Meal deliveries past their cutoff that the fill job cannot complete. Shown only when there are some, so Indian-only staff see no new row.
    const unfixable = await listUnfixable(visible);
    const first = unfixable[0];
    if (first) lines.push({
      key: "meal-fill", icon: UtensilsCrossedIcon, count: unfixable.length,
      label: `meal deliver${unfixable.length === 1 ? "y needs" : "ies need"} dishes`,
      sub: `next: ${dayLabel(first.deliveryDate)}`,
      action: go(`/dashboard/orders/${first.orderPublicId}`, "Open"),
    });
  }
  if (perms.orders) lines.push(
    { key: "missed", icon: CircleAlertIcon, count: c.byKind.missed, label: "missed days", sub: "past days nobody confirmed", action: go("/dashboard?type=missed#queue", "Review") },
    { key: "renewal", icon: RefreshCwIcon, count: c.byKind.renewal, label: "plans ending within 2 days", sub: "not renewed yet", action: go("/dashboard/renewals?ending=2", "Renew") },
  );
  if (perms.tickets) lines.push(
    { key: "ticket", icon: LifeBuoyIcon, count: c.byKind.ticket, label: "tickets waiting", sub: c.overdueTickets ? `${c.overdueTickets} overdue` : "open and in progress", action: go("/dashboard/tickets", "Tickets") },
  );
  if (lines.length === 0) return null;
  const open = lines.filter((l) => (l.count ?? 0) > 0).length;
  return (
    <ChartCard title="Needs action" subtitle={open === 0 ? "Nothing is waiting" : `${open} of ${lines.length} areas have work, worst first`}>
      <ul className="flex flex-col divide-y">
        {lines.map((l) => {
          const clear = l.count === 0;
          return (
            <li key={l.key} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <l.icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{l.bare ? l.label : l.count == null ? `? ${l.label}` : `${l.count} ${l.label}`}</div>
                <div className="text-muted-foreground truncate text-xs">{l.count == null ? "count unavailable" : l.sub}</div>
              </div>
              {clear ? (
                <Badge variant="success-light" className="[--ui-badge-tone:var(--ok)]">clear</Badge>
              ) : (
                l.action
              )}
            </li>
          );
        })}
      </ul>
    </ChartCard>
  );
}
