"use client";

import { parseIsoDateUtc, weekdayKey } from "@foundry/commons";
import { DatePicker } from "@/components/kit";
import { formatDateOnly } from "@/lib/format/datetime";

/** Never a native `<input type="date">`. */
export function DateField({
  id,
  label,
  optionalHint,
  value,
  onChange,
  today,
  minDate,
  maxDate,
  allowedDays,
  closedDates,
  holidayNames,
  triggerText,
}: {
  id: string;
  label: string;
  optionalHint?: string;
  value: string;
  onChange: (iso: string) => void;
  today: string;
  minDate?: string;
  maxDate?: string;
  allowedDays?: readonly string[];
  /** YYYY-MM-DD. */
  closedDates?: readonly string[];
  /** Date to holiday name; named days are tinted on the calendar. */
  holidayNames?: Record<string, string>;
  triggerText?: string;
}) {
  const allowed = allowedDays && allowedDays.length > 0 ? allowedDays : undefined;
  return (
    <DatePicker
      id={id}
      label={label}
      hint={optionalHint}
      value={value}
      onChange={onChange}
      format={(iso) => formatDateOnly(iso)}
      isHoliday={(iso) => !!closedDates?.includes(iso)}
      min={minDate ?? today}
      max={maxDate}
      triggerText={triggerText}
      disabledReason={(iso) => (closedDates?.includes(iso) ? `${holidayNames?.[iso] ? `${holidayNames[iso]}: we` : "We"} are closed that day. Pick another day` : allowed && !allowed.includes(weekdayKey(parseIsoDateUtc(iso))) ? "Not a delivery day" : undefined)}
    />
  );
}
