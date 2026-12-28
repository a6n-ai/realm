import type { StatItem } from "@foundry/ui/admin/stat-cards";
import { ActivityIcon, CalendarCheckIcon, PackageIcon, PauseIcon, ReceiptIcon, RefreshCwIcon, TruckIcon } from "lucide-react";
import { formatAed, fromIso } from "../plan-builder";
import type { OrderDetail } from "./service";

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(fromIso(iso)) : "—");

const daysBetween = (from: string, to: string) => Math.round((fromIso(to).getTime() - fromIso(from).getTime()) / 86_400_000);

/** The headline figures of one order, by its stage, in TiffinGrab's order. `money` is null for a viewer who may not see payments. */
export function orderSummary(o: OrderDetail, money: { paidAed: number; outstandingAed: number } | null, today: string): StatItem[] {
  const ended = o.status === "active" && o.lastDate !== null && o.lastDate < today;
  const notStarted = o.status === "pending" || (o.status === "active" && o.startDate > today);
  const owed = money?.outstandingAed ?? 0;
  const status = (value: string, hint: string): StatItem => ({ label: "Status", value, icon: ActivityIcon, hint });
  const balance: StatItem[] = money
    ? [{ label: "Balance due", value: formatAed(money.outstandingAed), icon: ReceiptIcon, tone: owed > 0 ? "bad" : "ok", hint: `${formatAed(money.paidAed)} paid of ${formatAed(o.totalAed)}` }]
    : [];

  const after = o.others.filter((x) => x.later && x.status !== "cancelled");
  const unpaidOnly = after.length > 0 && after.every((x) => x.paymentStatus === "unpaid");
  const renewed = !after.length ? "Not renewed" : unpaidOnly ? "Renewed, unpaid" : "Renewed";
  const left = o.lastDate ? daysBetween(today, o.lastDate) : -1;
  const inDays = (n: number) => (n === 0 ? "Today" : `In ${n} ${n === 1 ? "day" : "days"}`);
  const ends = (hint: string): StatItem => ({ label: "Ends", value: day(o.lastDate), icon: CalendarCheckIcon, hint });

  if (o.status === "cancelled" || ended) {
    const delivered = o.deliveries.filter((d) => d.status === "scheduled" && d.date < today).length;
    const head = o.status === "cancelled" ? status("Cancelled", "No more deliveries") : status("Ended", `Last delivery ${day(o.lastDate)}`);
    return [head, ...balance, { label: "Days delivered", value: `${delivered} / ${o.days}`, icon: PackageIcon, hint: "Before today" }, ends(o.status === "cancelled" || left < 0 ? renewed : `${inDays(left)} · ${renewed}`)];
  }

  if (notStarted) {
    const pending = o.status === "pending";
    // Nothing is on the calendar until a pending order starts, so every bought day is still left.
    const daysLeft = pending ? o.days : o.remaining;
    return [
      pending ? status("Pending", o.awaitsPayment ? "Waiting for payment" : "Waiting for approval") : status("Active", `Starts ${day(o.startDate)}`),
      { label: "Days left", value: `${daysLeft} / ${o.days}`, icon: PackageIcon, hint: pending ? "Not scheduled yet" : `${o.remaining} scheduled` },
      ...balance,
      { label: "Starts", value: day(o.startDate), icon: TruckIcon, hint: pending ? "Once the order starts" : inDays(daysBetween(today, o.startDate)) },
      ends(o.lastDate ? "Planned last delivery" : "Scheduled once the order is active"),
    ];
  }

  // Kitchen closures are not the customer's holds.
  const held = o.deliveries.filter((d) => d.status === "paused" && !d.holidayId).length;
  const max = o.pauseLimits.maxPauseDays;
  const next = after[0];
  return [
    status("Active", owed > 0 ? `${formatAed(owed)} still due` : "Running"),
    { label: "Days left", value: `${o.remaining} / ${o.days}`, icon: PackageIcon, hint: `${o.remaining} scheduled` },
    { label: "Next delivery", value: day(o.nextDate), icon: TruckIcon, hint: "Scheduled" },
    { label: "Hold days used", value: max === null ? String(held) : `${held} / ${max}`, icon: PauseIcon, hint: max === null ? "No limit" : `${Math.max(0, max - held)} left to pause` },
    // In its last days the question is whether there is a next plan.
    left >= 0 && left <= 2
      ? {
          label: "Renewed",
          value: next ? "Yes" : "Not yet",
          icon: RefreshCwIcon,
          tone: next ? "ok" : "bad",
          hint: next ? `${next.planName} starts ${day(next.startDate)}${unpaidOnly ? " · unpaid" : ""}` : `Ends ${day(o.lastDate)} · no next plan booked`,
        }
      : ends(left < 0 ? renewed : `${inDays(left)} · ${renewed}`),
  ];
}
