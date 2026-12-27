import { ConsoleLink } from "@foundry/ui/admin/router";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { pctText } from "../../../lib/discounts/pricing";
import { errorText } from "../../../lib/error-copy";
import { setOrderSlotFn } from "../../../lib/orders/orders.fns";
import { formatAed } from "../../../lib/plan-builder";
import { dayNumbers, DEFAULT_RULES, deliveryDaysLabel } from "../../../lib/rules";
import { vatText } from "../../../lib/vat";
import { Choice } from "../../customers/forms";
import { PaymentStatus, shortDate } from "../format";
import { Address, Notes, Owner } from "./edit";
import { Card, type OrderData, Row } from "./parts";
import { StartDate } from "./start-date";

const NO_SLOT = "none";

export function Overview({ data }: { data: OrderData }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const o = data.order;
  const open = o.status === "active" || o.status === "pending";

  async function changeSlot(slot: string | null) {
    setSaving(true);
    try {
      const res = await setOrderSlotFn({ data: { id: o.id, slot } });
      if (!res.ok) return toast.error(errorText(new Error(res.code)));
      toast.success("Delivery time saved");
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid content-start gap-4 lg:grid-cols-3">
      <Card title="Plan and schedule">
        <dl>
          <Row label="Plan">{[o.planName, o.sizeName].filter(Boolean).join(", ")}</Row>
          <Row label="Meals">{o.mealsLabel}</Row>
          {o.deliveryWeekdays ? <Row label="Delivers">{deliveryDaysLabel({ ...DEFAULT_RULES, deliveryDays: dayNumbers(o.deliveryWeekdays) })}</Row> : null}
          {data.slots.length || o.deliverySlot ? (
            <Row label="Delivery time">
              {data.canUpdate && open ? (
                <Choice
                  id="ord-slot"
                  value={o.deliverySlot ?? NO_SLOT}
                  disabled={saving}
                  onChange={(v) => void changeSlot(v === NO_SLOT ? null : v)}
                  placeholder="No slot"
                  options={[{ value: NO_SLOT, label: "No slot" }, ...[...new Set([...data.slots, ...(o.deliverySlot ? [o.deliverySlot] : [])])].map((s) => ({ value: s, label: s.replace("-", " – ") }))]}
                />
              ) : (
                (o.deliverySlot?.replace("-", " – ") ?? "No slot")
              )}
            </Row>
          ) : null}
          <Row label="Dates">
            {`${shortDate(o.startDate)} – ${shortDate(o.lastDate)}`} <StartDate data={data} />
          </Row>
        </dl>
      </Card>
      <Card title="Customer and delivery">
        <dl>
          <Row label="Customer">
            <ConsoleLink to={`/app/staff/customers/${o.customerId}`} className="underline-offset-4 hover:underline">
              {o.customerName}
            </ConsoleLink>
          </Row>
          <Row label="Phone">{o.customerPhone ? <span className="font-mono">{o.customerPhone}</span> : null}</Row>
          <Row label="Email">{o.customerEmail}</Row>
          <Row label="Deliver to">
            <Address data={data} />
          </Row>
          <Row label="Owner">
            <Owner data={data} />
          </Row>
          <Row label="Notes">
            <Notes data={data} />
          </Row>
          <Row label="Created">{new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: data.timeZone }).format(o.createdAt)}</Row>
        </dl>
      </Card>
      <Card title="Pricing">
        <dl>
          <Row label="Price">{`${formatAed(o.pricePerDayAed)} a day × ${o.days}`}</Row>
          {o.discountAed > 0 ? <Row label="Discount">{`${pctText(o.discountPct)} · −${formatAed(o.discountAed)}`}</Row> : null}
          {o.couponCode ? <Row label="Coupon">{`${o.couponCode} · −${formatAed(o.couponDiscountAed)}`}</Row> : null}
          {o.coinDiscountAed > 0 ? <Row label="Coins">{`${o.coinsUsed} used · −${formatAed(o.coinDiscountAed)}`}</Row> : null}
          <Row label="Total">
            <span className="font-mono tabular-nums">{formatAed(o.totalAed)}</span>
            {o.vatBps ? <span className="block text-xs text-muted-foreground">{vatText(o.totalAed, o.vatBps)}</span> : null}
          </Row>
          <Row label="Payment">
            <PaymentStatus status={o.paymentStatus} />
            {o.earnCoins > 0 ? <span className="block text-xs text-muted-foreground">{`Earns ${o.earnCoins} ${o.earnCoins === 1 ? "coin" : "coins"} when paid`}</span> : null}
          </Row>
        </dl>
      </Card>
    </div>
  );
}
