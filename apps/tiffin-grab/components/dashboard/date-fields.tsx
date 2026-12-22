"use client";

import { useState } from "react";
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Calendar } from "@foundry/ui/calendar";
import { cn } from "@foundry/ui/cn";
import { Input } from "@foundry/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@foundry/ui/popover";
import { useIsMobile } from "@foundry/ui/use-mobile";
import { TimePicker } from "@/components/reui/time-picker";
import { HoverHint } from "@/components/ds/hover-hint";
import { formatDateOnly } from "@/lib/format/datetime";

// Phones keep the native control. Every field speaks the native input's string (YYYY-MM-DD, HH:mm, YYYY-MM).

type FieldProps = {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  title?: string;
  "aria-label"?: string;
};

function NativeInput({ type, value, onChange, id, disabled, className, min, max, title, ...rest }: FieldProps & {
  type: "date" | "time" | "datetime-local" | "month";
  min?: string;
  max?: string;
}) {
  return (
    <HoverHint text={title}>
      <Input
        id={id} type={type} min={min} max={max} value={value} disabled={disabled}
        aria-label={rest["aria-label"]} className={className}
        onChange={(e) => onChange(e.target.value)}
      />
    </HoverHint>
  );
}

export function DateInput({
  value, onChange, min, max, allowed, clearable, id, disabled, className, title, placeholder = "Pick a date", ...rest
}: FieldProps & { min?: string; max?: string; allowed?: readonly string[]; clearable?: boolean }) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const sorted = allowed ? [...allowed].sort() : null;
  if (isMobile) {
    // The native control cannot grey single days, so a day outside `allowed` is ignored.
    const pick = sorted ? (v: string) => { if (!v || sorted.includes(v)) onChange(v); } : onChange;
    return <NativeInput type="date" {...{ value, min: sorted?.[0] ?? min, max: sorted?.at(-1) ?? max, id, disabled, className, title }} onChange={pick} aria-label={rest["aria-label"]} />;
  }
  const unavailable = [
    ...(min ? [{ before: min }] : []),
    ...(max ? [{ after: max }] : []),
    ...(sorted ? [(iso: string) => !sorted.includes(iso)] : []),
  ];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <HoverHint text={title}>
        <PopoverTrigger
          render={
            <Button
            id={id} type="button" variant="outline" disabled={disabled} aria-label={rest["aria-label"]}
            className={cn("justify-start gap-2 font-normal tabular-nums", !value && "text-muted-foreground", className)}
            />
          }
        >
            <CalendarIcon className="text-muted-foreground size-4" />
            {value ? formatDateOnly(value, { mode: "weekday" }) : placeholder}
        </PopoverTrigger>
      </HoverHint>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          value={value || null}
          defaultMonth={value ? undefined : (sorted?.[0] ?? min)?.slice(0, 7)}
          unavailable={unavailable}
          onValueChange={(next) => {
            if (typeof next === "string") onChange(next);
            setOpen(false);
          }}
          autoFocus
        />
        {clearable && value ? (
          <div className="flex justify-end border-t p-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => { onChange(""); setOpen(false); }}>
              Clear
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export function TimeInput({ value, onChange, id, disabled, className, placeholder, ...rest }: FieldProps) {
  const isMobile = useIsMobile();
  if (isMobile) {
    return <NativeInput type="time" {...{ value, onChange, id, disabled, className }} aria-label={rest["aria-label"]} />;
  }
  return (
    <TimePicker
      id={id} value={value || null} disabled={disabled} placeholder={placeholder}
      aria-label={rest["aria-label"]} className={className}
      onValueChange={(v) => onChange(v ?? "")}
    />
  );
}

export function DateTimeInput({
  value, onChange, id, disabled, className, clearable, ...rest
}: FieldProps & { clearable?: boolean }) {
  const isMobile = useIsMobile();
  if (isMobile) {
    return <NativeInput type="datetime-local" {...{ value, onChange, id, disabled, className }} aria-label={rest["aria-label"]} />;
  }
  const [date = "", time = ""] = value ? value.split("T") : [];
  return (
    <div className={cn("flex gap-2", className)}>
      <DateInput
        id={id} value={date} disabled={disabled} clearable={clearable}
        aria-label={rest["aria-label"]} className="flex-1"
        onChange={(d) => onChange(d ? `${d}T${time || "00:00"}` : "")}
      />
      <TimePicker
        value={time || null} disabled={disabled || !date} placeholder="Time"
        aria-label={rest["aria-label"] ? `${rest["aria-label"]} time` : "Time"}
        onValueChange={(t) => onChange(`${date}T${t ?? "00:00"}`)}
      />
    </div>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function MonthInput({ value, onChange, id, disabled, className, placeholder = "Pick a month", ...rest }: FieldProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [y, m] = value ? value.split("-").map(Number) : [new Date().getFullYear(), 0];
  const [year, setYear] = useState(y);
  if (isMobile) {
    return <NativeInput type="month" {...{ value, onChange, id, disabled, className }} aria-label={rest["aria-label"]} />;
  }
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setYear(y); }}>
      <PopoverTrigger
        render={
          <Button
          id={id} type="button" variant="outline" disabled={disabled} aria-label={rest["aria-label"]}
          className={cn("justify-start gap-2 font-normal tabular-nums", !value && "text-muted-foreground", className)}
          />
        }
      >
          <CalendarIcon className="text-muted-foreground size-4" />
          {value ? `${MONTHS[m - 1]} ${y}` : placeholder}
      </PopoverTrigger>
      <PopoverContent className="flex w-64 flex-col gap-2 p-2" align="start">
        <div className="flex items-center justify-between">
          <Button type="button" variant="ghost" size="icon" aria-label="Previous year" onClick={() => setYear(year - 1)}>
            <ChevronLeftIcon />
          </Button>
          <span className="text-sm font-medium tabular-nums">{year}</span>
          <Button type="button" variant="ghost" size="icon" aria-label="Next year" onClick={() => setYear(year + 1)}>
            <ChevronRightIcon />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {MONTHS.map((label, i) => (
            <Button
              key={label} type="button" size="sm"
              variant={value && year === y && i + 1 === m ? "default" : "ghost"}
              onClick={() => { onChange(`${year}-${String(i + 1).padStart(2, "0")}`); setOpen(false); }}
            >
              {label}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
