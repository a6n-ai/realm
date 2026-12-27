import { Button } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { PageLoading } from "@foundry/navigation/page-loading";
import { SettingsCard } from "@foundry/ui/admin/settings-card";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { PHONE_COUNTRY } from "../../../../lib/customers/phone";
import { errorText } from "../../../../lib/error-copy";
import { MOVE_WINDOW_RANGE } from "../../../../lib/orders/move-window";
import type { PauseLimits } from "../../../../lib/orders/pause-limits";
import { deliverySettingsFn, saveGeneralFn, saveDeliverySlotsFn, savePauseLimitsFn, saveMoveWindowFn, saveVatFn } from "../../../../lib/settings/settings.fns";

export const Route = createFileRoute("/app/staff/settings/general")({
  loader: () => deliverySettingsFn(),
  pendingComponent: () => <PageLoading layout="form" />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: GeneralSettingsPage,
});

const ZONES = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["Asia/Dubai"];

function GeneralSettingsPage() {
  const data = Route.useLoaderData();
  if (!data) return <DeniedState />;
  return (
    <div className="grid gap-4">
      <TimeAndRegionCard general={data.general} canUpdate={data.canUpdate} />
      <DeliverySlotsCard slots={data.deliverySlots} canUpdate={data.canUpdate} />
      <VatCard vatBps={data.vatBps} canUpdate={data.canUpdate} />
      <PauseLimitsCard limits={data.pauseLimits} canUpdate={data.canUpdate} />
      <MoveWindowCard days={data.moveWindowDays} canUpdate={data.canUpdate} />
    </div>
  );
}

function DeliverySlotsCard({ slots, canUpdate }: { slots: string[]; canUpdate: boolean }) {
  const router = useRouter();
  // One slot per line: the easiest list to edit without a row editor.
  const [text, setText] = useState(slots.join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const list = text.split("\n").map((s) => s.replace(/\s+/g, "")).filter(Boolean);
      await saveDeliverySlotsFn({ data: { slots: list } });
      toast.success("Delivery slots saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save}>
      <SettingsCard
        title="Delivery slots"
        description="The time windows a customer picks at checkout and staff pick on an order. The packing sheet sorts bags by slot. Leave empty to not ask."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <Field id="delivery-slots" label="Slots, one per line">
          <Textarea id="delivery-slots" rows={4} placeholder={"03:00-06:00\n06:00-09:00"} disabled={!canUpdate} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="delivery-slots-hint" />
          <p id="delivery-slots-hint" className="text-xs text-muted-foreground">24-hour time, like 06:00-09:00. Orders keep the slot they were placed with.</p>
        </Field>
      </SettingsCard>
    </form>
  );
}

function VatCard({ vatBps, canUpdate }: { vatBps: number; canUpdate: boolean }) {
  const router = useRouter();
  const [rate, setRate] = useState(vatBps ? String(vatBps / 100) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await saveVatFn({ data: { vatBps: Math.round(Number(rate) * 100) } });
      toast.success("VAT saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save}>
      <SettingsCard
        title="VAT"
        description="Your prices already include VAT, so totals do not change. A rate makes orders and estimates say how much VAT is inside."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field id="vat-rate" label="VAT rate (%)">
            <Input id="vat-rate" type="number" min={0} max={30} step={0.01} placeholder="Not shown" disabled={!canUpdate} value={rate} onChange={(e) => setRate(e.target.value)} aria-describedby="vat-rate-hint" />
            <p id="vat-rate-hint" className="text-xs text-muted-foreground">UAE VAT is 5. Leave empty if you are not VAT registered.</p>
          </Field>
        </div>
      </SettingsCard>
    </form>
  );
}

const LIMITS = [
  { key: "maxPauses", label: "Pauses per order", hint: "Separate runs of paused days." },
  { key: "maxPauseDays", label: "Paused days per order", hint: "All paused days together." },
  { key: "maxPauseStretch", label: "Longest pause", hint: "Delivery days in a row." },
] as const;

function PauseLimitsCard({ limits, canUpdate }: { limits: PauseLimits; canUpdate: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState(() => Object.fromEntries(LIMITS.map(({ key }) => [key, limits[key]?.toString() ?? ""])));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const limit = (key: keyof PauseLimits) => (values[key] ? Number(values[key]) : null);
    try {
      await savePauseLimitsFn({ data: { maxPauses: limit("maxPauses"), maxPauseDays: limit("maxPauseDays"), maxPauseStretch: limit("maxPauseStretch") } });
      toast.success("Pause limits saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save}>
      <SettingsCard
        title="Pause limits"
        description="How much a customer may pause on one order. Leave a field empty for no limit. Staff are not limited."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <div className="grid items-start gap-4 sm:grid-cols-3">
          {LIMITS.map(({ key, label, hint }) => (
            <Field key={key} id={key} label={label}>
              <Input id={key} type="number" min={1} max={999} step={1} placeholder="No limit" disabled={!canUpdate} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} aria-describedby={`${key}-hint`} />
              <p id={`${key}-hint`} className="text-xs text-muted-foreground">{hint}</p>
            </Field>
          ))}
        </div>
      </SettingsCard>
    </form>
  );
}

function MoveWindowCard({ days, canUpdate }: { days: number; canUpdate: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(String(days));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await saveMoveWindowFn({ data: { moveWindowDays: Number(value) } });
      toast.success("Move window saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save}>
      <SettingsCard
        title="Moving a day"
        description="How far past an order's last delivery a customer or staff member may move a day to."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <Field id="move-window" label="Move window (days)">
          <Input id="move-window" type="number" min={MOVE_WINDOW_RANGE.min} max={MOVE_WINDOW_RANGE.max} step={1} disabled={!canUpdate} value={value} onChange={(e) => setValue(e.target.value)} aria-describedby="move-window-hint" />
          <p id="move-window-hint" className="text-xs text-muted-foreground">{MOVE_WINDOW_RANGE.min} to {MOVE_WINDOW_RANGE.max}. Days already on the calendar are not affected.</p>
        </Field>
      </SettingsCard>
    </form>
  );
}

function TimeAndRegionCard({ general, canUpdate }: { general: { timeZone: string; deliveryDays: readonly number[]; cutoffHour: number }; canUpdate: boolean }) {
  const router = useRouter();
  const [timeZone, setTimeZone] = useState(general.timeZone);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await saveGeneralFn({
        data: {
          timeZone,
          deliveryDays: [...general.deliveryDays],
          cutoffHour: general.cutoffHour,
        },
      });
      toast.success("General settings saved");
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save}>
      <SettingsCard
        title="Time and region"
        description="Timezone and currency for orders and schedules."
        footer={<FormError error={error} />}
        action={canUpdate ? <Button type="submit" disabled={pending}>Save</Button> : undefined}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field id="timezone" label="Timezone">
            <Input id="timezone" list="timezones" required disabled={!canUpdate} value={timeZone} onChange={(e) => setTimeZone(e.target.value)} />
            <datalist id="timezones">
              {ZONES.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </Field>
          <Field id="currency" label="Currency">
            <Input id="currency" readOnly value="AED" aria-describedby="currency-hint" />
            <p id="currency-hint" className="text-xs text-muted-foreground">All amounts are in UAE dirhams.</p>
          </Field>
          <Field id="phone-country" label="Phone country">
            <Input id="phone-country" readOnly value={PHONE_COUNTRY.label} />
          </Field>
        </div>
      </SettingsCard>
    </form>
  );
}
