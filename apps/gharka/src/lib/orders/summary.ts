import type { Stat } from "../../components/page/stat";
import { formatAed, fromIso } from "../plan-builder";
import type { OrderDetail } from "./service";

const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(fromIso(iso)) : "—");

/** The headline figures of one order, by its stage. `owedAed` is null for a viewer who may not see payments. */
export function orderSummary(o: OrderDetail, owedAed: number | null, today: string): Stat[] {
  const owed: Stat[] = owedAed === null ? [] : [{ label: "Amount owed", value: formatAed(owedAed), hint: owedAed > 0 ? "Not yet paid" : "Nothing due" }];
  if (o.status === "pending")
    return [...owed, { label: "First delivery", value: day(o.startDate), hint: "Once the order starts" }, { label: "Days", value: o.days, hint: "Bought" }];

  const ends: Stat = { label: "Ends", value: day(o.lastDate), hint: "Last delivery" };
  if (o.status === "cancelled" || (o.lastDate !== null && o.lastDate < today)) {
    const delivered = o.deliveries.filter((d) => d.status === "scheduled" && d.date < today).length;
    return [...owed, { label: "Days delivered", value: delivered, hint: `of ${o.days}` }, ends];
  }
  return [
    ...owed,
    { label: "Days left", value: o.remaining, hint: `of ${o.days}` },
    { label: "Next delivery", value: day(o.nextDate), hint: "Scheduled" },
    { label: "Paused days", value: o.deliveries.filter((d) => d.status === "paused").length, hint: "Added at the end" },
    ends,
  ];
}
