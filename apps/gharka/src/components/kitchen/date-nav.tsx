import { ConsoleLink, useConsoleRouter } from "@foundry/ui/admin/router";
import { Input } from "@foundry/ui/admin/input";
import { addDays, fromIso, toIso } from "../../lib/plan-builder";
import { TAB_LINK } from "../link-class";

// Previous, a date, next, and back to the current one. No `date` in the URL means today. `keep` is other search params to carry along.
export function DateNav({ to, date, step, noun, currentLabel, keep }: { to: string; date: string; step: number; noun: string; currentLabel: string; keep?: Record<string, unknown> }) {
  const navigate = useConsoleRouter().useNavigate();
  const shift = (n: number) => ({ ...keep, date: toIso(addDays(fromIso(date), n)) });
  return (
    <nav aria-label={`Choose ${noun}`} className="flex flex-wrap items-center gap-1 print:hidden">
      <ConsoleLink to={to} search={shift(-step)} className={TAB_LINK}>
        Previous
      </ConsoleLink>
      {/* Keyed, not controlled: a half-typed year must not move the page. */}
      <Input key={date} type="date" aria-label={`Choose ${noun}`} className="w-40" defaultValue={date} onChange={(e) => e.target.value >= "2000" && navigate({ search: { ...keep, date: e.target.value } })} />
      <ConsoleLink to={to} search={shift(step)} className={TAB_LINK}>
        Next
      </ConsoleLink>
      <ConsoleLink to={to} search={{ ...keep }} className={TAB_LINK}>
        {currentLabel}
      </ConsoleLink>
    </nav>
  );
}
