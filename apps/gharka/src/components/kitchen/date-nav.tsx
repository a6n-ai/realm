import { Button, buttonVariants } from "@foundry/ui/admin/button";
import { ConsoleLink, useConsoleRouter } from "@foundry/ui/admin/router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useRef } from "react";
import { addDays, formatDay, fromIso, toIso } from "../../lib/plan-builder";

const CONTROL = { variant: "secondary", size: "large" } as const;

// Previous, the date (a tap opens the date picker), next, and back to the current one: one row of equal-height controls.
// No `date` in the URL means today. `keep` is other search params to carry along; `label` replaces the formatted date.
export function DateNav({ to, date, step, noun, currentLabel, keep, label }: { to: string; date: string; step: number; noun: string; currentLabel: string; keep?: Record<string, unknown>; label?: string }) {
  const navigate = useConsoleRouter().useNavigate();
  const picker = useRef<HTMLInputElement>(null);
  const shift = (n: number) => ({ ...keep, date: toIso(addDays(fromIso(date), n)) });
  return (
    <nav aria-label={`Choose ${noun}`} className="flex w-full items-center gap-2 print:hidden sm:w-auto">
      <ConsoleLink to={to} search={shift(-step)} aria-label={`Previous ${noun}`} className={buttonVariants({ ...CONTROL, svgOnly: true })}>
        <ChevronLeftIcon />
      </ConsoleLink>
      <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
        <Button {...CONTROL} fullWidth aria-label={`Choose ${noun}: ${label ?? formatDay(fromIso(date))}`} onClick={() => picker.current?.showPicker?.()}>
          {label ?? formatDay(fromIso(date))}
        </Button>
        {/* Keyed, not controlled: a half-typed year must not move the page. */}
        <input
          key={date}
          ref={picker}
          type="date"
          tabIndex={-1}
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-0"
          defaultValue={date}
          onChange={(e) => e.target.value >= "2000" && navigate({ search: { ...keep, date: e.target.value } })}
        />
      </div>
      <ConsoleLink to={to} search={shift(step)} aria-label={`Next ${noun}`} className={buttonVariants({ ...CONTROL, svgOnly: true })}>
        <ChevronRightIcon />
      </ConsoleLink>
      <ConsoleLink to={to} search={{ ...keep }} className={buttonVariants(CONTROL)}>
        {currentLabel}
      </ConsoleLink>
    </nav>
  );
}
