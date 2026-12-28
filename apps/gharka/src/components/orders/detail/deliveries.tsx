import { DeliveryCalendar } from "@foundry/ui/admin/delivery-calendar";
import { useState } from "react";
import { dayLabel } from "./day-label";
import { DayPanel } from "./day-panel";
import { Card, type OrderData } from "./parts";
import { PauseDays } from "./pause-days";

const TONE = { scheduled: "neutral", paused: "warn", cancelled: "bad" } as const;

export function Deliveries({ data }: { data: OrderData }) {
  const o = data.order;
  const byDate = new Map(o.deliveries.map((d) => [d.date, d]));
  const first = (byDate.has(data.today) ? data.today : (o.nextDate ?? o.deliveries[0]?.date)) ?? data.today;
  const [selected, setSelected] = useState(first);
  const day = byDate.get(selected);
  const marks = Object.fromEntries(o.deliveries.map((d) => [d.date, { label: dayLabel(d, data.today, data.now), tone: TONE[d.status as keyof typeof TONE] }]));
  const waiting = o.status === "pending";
  const cardUnpaid = data.pay?.money?.payments.some((p) => p.method === "stripe" && (p.status === "pending" || p.status === "expired")) && data.pay.money.outstandingAed > 0;

  if (waiting)
    return (
      <Card title={`Deliveries · ${o.days} days, ${o.awaitsPayment ? "not paid" : "not approved"}`}>
        <p className="text-sm text-muted-foreground">
          {o.awaitsPayment ? "Starts by itself once it is paid in full. Take the payment on the Payments tab." : cardUnpaid ? "The customer started a card payment and has not finished it. Approve only if they will pay another way." : "Approving books the delivery days. Record cash on the Payments tab when you get it."}
        </p>
      </Card>
    );

  return (
    <div className="grid content-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card title={`Deliveries · ${o.remaining} of ${o.days} to go`}>
        <div className="flex justify-end">
          <PauseDays data={data} />
        </div>
        <DeliveryCalendar days={marks} selected={selected} onSelect={setSelected} />
      </Card>
      {day ? (
        <DayPanel key={day.date} data={data} day={day} />
      ) : (
        <Card title="No delivery">
          <p className="text-sm text-muted-foreground">Pick a delivery day in the calendar.</p>
        </Card>
      )}
    </div>
  );
}
