import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { Panel } from "@foundry/ui/admin/panel";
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
import type { Stage } from "../../../lib/inquiries/schemas";
import { Choice } from "../../customers/forms";
import { STAGE_LABEL } from "../../inquiries/forms";
import { PaymentStatus, shortDate } from "../format";
import { Address, Notes } from "./edit";
import type { OrderData } from "./parts";
import { StartDate } from "./start-date";

const NO_SLOT = "none";
const stamp = (at: number, timeZone: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(at);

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
    <div className="grid content-start gap-4 lg:grid-cols-2">
      <Panel flush title="Plan & schedule">
        <DescriptionList layout="rows">
          <Description title="Plan" content={o.planName} />
          <Description title="Meal size" content={o.sizeName} />
          <Description title="Meal slots" content={o.mealsLabel} />
          {o.items.length ? <Description title="Items" content={o.items.map((i) => `${i.count} × ${i.name}`).join(", ")} /> : null}
          {o.deliveryWeekdays ? <Description title="Delivery days" content={deliveryDaysLabel({ ...DEFAULT_RULES, deliveryDays: dayNumbers(o.deliveryWeekdays) })} /> : null}
          {data.slots.length || o.deliverySlot ? (
            <Description title="Delivery time" content={data.canUpdate && open ? (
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
              )} />
          ) : null}
          <Description title="Start" content={<>{`${shortDate(o.startDate)} – ${shortDate(o.lastDate)}`} <StartDate data={data} /></>} />
        </DescriptionList>
      </Panel>
      <Panel
        flush
        title="Customer & delivery"
        action={
          <ConsoleLink to={`/app/staff/customers/${o.customerId}`} className="text-sm underline-offset-4 hover:underline">
            Customer profile
          </ConsoleLink>
        }
      >
        <DescriptionList layout="rows">
          <Description title="Name" content={o.customerName} />
          {data.canSeeContact ? (
            <>
              <Description title="Phone" content={o.customerPhone ? <a href={`tel:${o.customerPhone}`} className="font-mono underline-offset-4 hover:underline">{o.customerPhone}</a> : null} />
              <Description title="Email" content={o.customerEmail ? <a href={`mailto:${o.customerEmail}`} className="underline-offset-4 hover:underline">{o.customerEmail}</a> : null} />
              <Description title="Address" content={<>
                <Address data={data} />
              </>} />
            </>
          ) : null}
          <Description title="Notes" content={<>
            <Notes data={data} />
          </>} />
          <Description title="Order ID" content={<>
            <span className="font-mono text-xs">{o.id}</span>
          </>} />
          <Description title="Created" content={stamp(o.createdAt, data.timeZone)} />
          <Description title="Updated" content={stamp(o.updatedAt, data.timeZone)} />
        </DescriptionList>
      </Panel>
      {o.inquiry ? (
        <Panel flush title="Inquiry">
          <DescriptionList layout="rows">
            <Description title="Person" content={<>
              <ConsoleLink to={`/app/staff/inquiries/${o.inquiry.id}`} className="underline-offset-4 hover:underline">
                {o.inquiry.name}
              </ConsoleLink>
            </>} />
            <Description title="Stage" content={STAGE_LABEL[o.inquiry.stage as Stage] ?? o.inquiry.stage} />
            <Description title="Owner" content={o.inquiry.ownerName} />
            <Description title="Follow up" content={o.inquiry.followUpAt ? stamp(o.inquiry.followUpAt, data.timeZone) : null} />
          </DescriptionList>
        </Panel>
      ) : null}
      <Panel flush title="Pricing" description="Snapshot taken at checkout.">
        <DescriptionList layout="rows">
          <Description title="Price" content={`${formatAed(o.pricePerDayAed)} a day × ${o.days}`} />
          {o.discountAed > 0 ? <Description title="Discount" content={`${pctText(o.discountPct)} · −${formatAed(o.discountAed)}`} /> : null}
          {o.couponCode ? <Description title="Coupon" content={`${o.couponCode} · −${formatAed(o.couponDiscountAed)}`} /> : null}
          {o.coinDiscountAed > 0 ? <Description title="Coins" content={`${o.coinsUsed} used · −${formatAed(o.coinDiscountAed)}`} /> : null}
          <Description title="Total" content={<>
            <span className="font-mono tabular-nums">{formatAed(o.totalAed)}</span>
            {o.vatBps ? <span className="block text-xs text-muted-foreground">{vatText(o.totalAed, o.vatBps)}</span> : null}
          </>} />
          <Description title="Payment" content={<>
            <PaymentStatus status={o.paymentStatus} />
            {o.earnCoins > 0 ? <span className="block text-xs text-muted-foreground">{`Earns ${o.earnCoins} ${o.earnCoins === 1 ? "coin" : "coins"} when paid`}</span> : null}
          </>} />
        </DescriptionList>
      </Panel>
    </div>
  );
}
