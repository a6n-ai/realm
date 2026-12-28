import { Button } from "@foundry/ui/admin/button";
import { Stepper } from "@foundry/ui/admin/stepper";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { errorText } from "../../../lib/error-copy";
import { dayNotes } from "../../../lib/orders/day-notes";
import { chooseDishFn, moveDayFn, orderDayFn, pauseDayFn, resumeDayFn, setDayAddressFn } from "../../../lib/orders/orders.fns";
import type { DeliveryRow } from "../../../lib/orders/service";
import { Choice } from "../../customers/forms";
import { shortDate } from "../format";
import { dayLabel, dayStep } from "./day-label";
import { Card, type OrderData } from "./parts";

const ORDER_ADDRESS = "order";

type Meals =Awaited<ReturnType<typeof orderDayFn>>;

export function DayPanel({ data, day }: { data: OrderData; day: DeliveryRow }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState("");
  const [meals, setMeals] = useState<{ value: Meals } | "error" | null>(null);
  const [retry, setRetry] = useState(0);
  const o = data.order;
  const open = data.canUpdate && o.status === "active" && data.now < day.cutoffAt && !day.holidayId;
  const targets = data.moveTo[day.date] ?? [];
  const step = dayStep(day, data.today, data.now);

  // `o` is a new object after every reload, so the dishes are read again with it.
  useEffect(() => {
    let stale = false;
    setMeals(null);
    orderDayFn({ data: { orderId: o.id, date: day.date } }).then(
      (value) => !stale && setMeals({ value }),
      () => !stale && setMeals("error"),
    );
    return () => {
      stale = true;
    };
  }, [o, day.date, retry]);

  async function run(call: () => Promise<{ ok: true } | { ok: false; code: string }>, done: string) {
    setBusy(true);
    try {
      const res = await call();
      if (res.ok) toast.success(done);
      else toast.error(errorText(new Error(res.code)));
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const ref = { orderId: o.id, date: day.date };
  return (
    <Card title={shortDate(day.date)}>
      <p className="text-sm text-muted-foreground">{dayLabel(day, data.today, data.now)}</p>
      {dayNotes(o, day, data.now, data.canUpdate).map((note) => (
        <p key={note} className="text-sm text-muted-foreground">
          {note}
        </p>
      ))}
      {step === null || o.status !== "active" ? null : (
        <Stepper
          current={step}
          aria-label="Delivery progress"
          steps={[
            { label: "Scheduled", detail: step === 0 ? "Changes open" : null },
            { label: "Changes closed", detail: step === 1 ? "Cooking" : null },
            { label: "Delivery day", detail: shortDate(day.date) },
          ]}
        />
      )}
      {data.canSeeContact ? (
        <div className="grid gap-1 text-sm">
          <h3 className="text-xs text-muted-foreground">Delivering to</h3>
          <p>{day.addressText ?? o.addressText ?? "No address on this order."}</p>
          {day.addressText ? <p className="text-xs text-muted-foreground">This delivery only.</p> : null}
          {open && day.status === "scheduled" && data.addresses.length ? (
            <Choice
              id="day-address"
              value={day.addressId ?? ORDER_ADDRESS}
              disabled={busy}
              onChange={(v) => void run(() => setDayAddressFn({ data: { ...ref, addressId: v === ORDER_ADDRESS ? null : v } }), "Address saved for this day")}
              placeholder="Deliver this day somewhere else"
              options={[{ value: ORDER_ADDRESS, label: "The order's address" }, ...data.addresses.map((a) => ({ value: a.id, label: a.label }))]}
            />
          ) : null}
        </div>
      ) : null}
      {open && (day.status === "scheduled" || day.status === "paused") ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            {day.status === "scheduled" ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => pauseDayFn({ data: ref }), `${shortDate(day.date)} paused, a day was added at the end`)}>
                Pause
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => resumeDayFn({ data: ref }), `${shortDate(day.date)} resumed`)}>
                Resume
              </Button>
            )}
          </div>
          {targets.length ? (
            <div className="flex items-end gap-2">
              <div className="grid flex-1 gap-1">
                <label htmlFor="day-move" className="text-xs text-muted-foreground">
                  Move to
                </label>
                <Choice id="day-move" value={to} disabled={busy} onChange={setTo} placeholder="Pick a date" options={targets.map((d) => ({ value: d, label: shortDate(d) }))} />
              </div>
              <Button size="sm" variant="outline" disabled={busy || !targets.includes(to)} onClick={() => void run(() => moveDayFn({ data: { ...ref, to } }), `Moved to ${shortDate(to)}`)}>
                Move
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      {data.order.items.length ? (
        <div className="grid gap-1">
          <h3 className="text-xs text-muted-foreground">Portions</h3>
          <p className="text-sm">{data.order.items.map((i) => `${i.count} × ${i.name}`).join(" · ")}</p>
        </div>
      ) : null}
      <div className="grid gap-2">
        <h3 className="text-xs text-muted-foreground">Dishes</h3>
        {meals === null ? (
          <p className="text-sm text-muted-foreground" role="status">
            Loading dishes…
          </p>
        ) : meals === "error" ? (
          <div className="flex items-center gap-2 text-sm">
            <span>Could not load the dishes.</span>
            <Button size="sm" variant="ghost" onClick={() => setRetry(retry + 1)}>
              Retry
            </Button>
          </div>
        ) : !meals.value?.length ? (
          <p className="text-sm text-muted-foreground">{meals.value ? "Nothing is on the menu for this day." : "Menu not released yet. Dishes show once this week's menu is released."}</p>
        ) : (
          meals.value.map((m) => (
            <div key={m.key} className="grid gap-1 text-sm">
              <label htmlFor={`dish-${m.key}`} className="text-xs text-muted-foreground">
                {m.category}
              </label>
              {open && day.status === "scheduled" && m.options.length > 1 ? (
                <Choice
                  id={`dish-${m.key}`}
                  value={m.dishId}
                  disabled={busy}
                  onChange={(dishId) => void run(() => chooseDishFn({ data: { ...ref, category: m.key, dishId } }), "Dish saved")}
                  placeholder="Pick a dish"
                  options={m.options.map((d) => ({ value: d.dishId, label: d.name }))}
                />
              ) : (
                <span id={`dish-${m.key}`}>{m.name}</span>
              )}
            </div>
          ))
        )}
      </div>
    </Card>
  );
}
