import { Input } from "@foundry/ui/admin/input";
import { countDeliveryDays, MAX_PLAN_DAYS, rangeHint } from "../../lib/order-periods/period";
import { formatDay, fromIso, isDeliveryDay, toIso } from "../../lib/plan-builder";
import type { BusinessRules } from "../../lib/rules";
import { Field } from "../customers/forms";

/** A day a custom period may start on: a delivery day, not before the first one still open. */
export const isOpenStart = (start: string, earliest: Date, rules: BusinessRules) => start >= toIso(earliest) && isDeliveryDay(fromIso(start), rules);

/** The staff forms' first and last day of a custom period. `rules` are the picked day set's. */
export function CustomDates({ start, end, earliest, rules, fewest, onChange }: { start: string; end: string; earliest: Date; rules: BusinessRules; fewest: number; onChange: (start: string, end: string) => void }) {
  const days = countDeliveryDays(start, end, rules);
  const closed = start !== "" && !isOpenStart(start, earliest, rules);
  const short = days < fewest || days > MAX_PLAN_DAYS;
  return (
    <div className="grid gap-2">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="custom-start" label="Start date">
          <Input id="custom-start" type="date" min={toIso(earliest)} value={start} onChange={(e) => onChange(e.target.value, end)} />
        </Field>
        <Field id="custom-end" label="End date">
          <Input id="custom-end" type="date" min={start || toIso(earliest)} value={end} onChange={(e) => onChange(start, e.target.value)} />
        </Field>
      </div>
      <p role="status" className={closed ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
        {closed
          ? `The start date must be a delivery day, ${formatDay(earliest)} or later.`
          : start && end
            ? `${days} delivery ${days === 1 ? "day" : "days"}${short ? `. ${rangeHint(fewest, days)}.` : ""}`
            : `At least ${fewest} delivery days.`}
      </p>
    </div>
  );
}
