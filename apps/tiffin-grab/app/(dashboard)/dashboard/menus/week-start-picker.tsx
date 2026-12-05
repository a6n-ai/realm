"use client";

import { useState } from "react";
import { CalendarIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Calendar } from "@foundry/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@foundry/ui/popover";
import type { PlanType } from "@/db/schema/enums";
import { formatDateOnly } from "@/lib/format/datetime";
import { isoToLocalDate } from "@foundry/commons/util/dates";
import { TEMPLATES } from "@/lib/catalog/templates";

function label(value: string, dayName: string): string {
  if (!value) return `Pick a ${dayName}`;
  return formatDateOnly(value, { mode: "weekday" });
}

// A Monday for Indian weeks, a Sunday for Health weeks; the calendar disables every other day so
// the constraint is enforced at the input, not validated after the fact.
export function WeekStartPicker({
  template, value, onChange, disabledDates = [],
}: { template: PlanType; value: string; onChange: (iso: string) => void; disabledDates?: string[] }) {
  const [open, setOpen] = useState(false);
  const taken = new Set(disabledDates);
  const sunday = TEMPLATES[template].weekStartDay === "sun";
  const startDay = sunday ? 0 : 1;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
          variant="outline"
          className="w-56 justify-start gap-2 font-normal tabular-nums"
          />
        }
      >
          <CalendarIcon className="size-4 text-muted-foreground" />
          {label(value, sunday ? "Sunday" : "Monday")}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          value={value || null}
          unavailable={(iso) => isoToLocalDate(iso).getDay() !== startDay || taken.has(iso)}
          onValueChange={(next) => {
            if (typeof next === "string") onChange(next);
            setOpen(false);
          }}
          autoFocus
        />
      </PopoverContent>
    </Popover>
  );
}
