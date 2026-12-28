import type { Stat } from "../../components/page/stat";
import { formatAed, fromIso } from "../plan-builder";
import type { OrderDetail } from "./service";

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(fromIso(iso)) : "—");

/** The headline figures of one order, by its stage. `money` is null for a viewer who may not see payments. */
export function orderSummary(o: OrderDetail, money: { paidAed: number; outstandingAed: number } | null, today: string): Stat[] {
  const ended = o.status === "active" && o.lastDate !== null && o.lastDate < today;
  const status: Stat =
    o.status === "pending"
      ? { label: "Status", value: "Pending", hint: o.awaitsPayment ? "Waiting for payment" : "Waiting for approval" }
      : o.status === "cancelled"
        ? { label: "Status", value: "Cancelled", hint: "No more deliveries" }
        : ended
          ? { label: "Status", value: "Ended", hint: `Last delivery ${day(o.lastDate)}` }
          : { label: "Status", value: "Active", hint: o.startDate > today ? `Starts ${day(o.startDate)}` : "Running" };
  const balance: Stat[] = money ? [{ label: "Balance due", value: formatAed(money.outstandingAed), hint: `${formatAed(money.paidAed)} paid of ${formatAed(o.totalAed)}` }] : [];
  const head = [status, ...balance];
  if (o.status === "pending")
    return [...head, { label: "First delivery", value: day(o.startDate), hint: "Once the order starts" }, { label: "Days", value: String(o.days), hint: "Bought" }];

  const after = o.others.filter((x) => x.later && x.status !== "cancelled");
  const renewed = !after.length ? "Not renewed" : after.some((x) => x.paymentStatus !== "unpaid") ? "Renewed" : "Renewed, unpaid";
  const left = o.lastDate ? Math.round((fromIso(o.lastDate).getTime() - fromIso(today).getTime()) / 86_400_000) : -1;
  const ends: Stat = { label: "Ends", value: day(o.lastDate), hint: o.status === "cancelled" || left < 0 ? renewed : `${left === 0 ? "Today" : `In ${left} ${left === 1 ? "day" : "days"}`} · ${renewed}` };
  if (o.status === "cancelled" || ended) {
    const delivered = o.deliveries.filter((d) => d.status === "scheduled" && d.date < today).length;
    return [...head, { label: "Days delivered", value: `${delivered} / ${o.days}`, hint: "Before today" }, ends];
  }
  // Kitchen closures are not the customer's holds.
  const held = o.deliveries.filter((d) => d.status === "paused" && !d.holidayId).length;
  const max = o.pauseLimits.maxPauseDays;
  return [
    ...head,
    { label: "Days left", value: `${o.remaining} / ${o.days}`, hint: `${o.remaining} scheduled` },
    { label: "Next delivery", value: day(o.nextDate), hint: "Scheduled" },
    { label: "Hold days used", value: max === null ? String(held) : `${held} / ${max}`, hint: max === null ? "No limit" : `${Math.max(0, max - held)} left to pause` },
    ends,
  ];
}
