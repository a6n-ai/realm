import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../../lib/error-copy";
import { fillWeekFn, releaseWeekFn } from "../../lib/menu/menu.fns";
import type { Missing } from "../../lib/menu/service";
import { formatDay, fromIso } from "../../lib/plan-builder";
import { MENU_ERRORS } from "./add-dish-dialog";

/** Fill and release for the day view and the calendar: a refusal is kept as text, beside the list of what is missing. */
export function useWeekActions() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // The gaps a release was refused for, and in which week, so the calendar can list them in that week.
  const [refused, setRefused] = useState<{ weekStart: string; missing: Missing[] } | null>(null);

  async function act(weekStart: string, action: () => Promise<{ ok: true } | { ok: false; code: string; missing?: Missing[] }>, success: string) {
    setError(null);
    setRefused(null);
    setPending(true);
    try {
      const res = await action();
      if (res.ok) toast.success(success);
      else {
        setError(MENU_ERRORS[res.code] ?? errorText(new Error(res.code)));
        if (res.missing) setRefused({ weekStart, missing: res.missing });
      }
      await router.invalidate();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return {
    error,
    refused,
    pending,
    fill: (weekStart: string) => act(weekStart, () => fillWeekFn({ data: { weekStart } }), "Week filled"),
    release: (weekStart: string) => act(weekStart, () => releaseWeekFn({ data: { weekStart } }), "Week released"),
  };
}

export function ReleaseWeekDialog({ onOpenChange, onConfirm }: { onOpenChange: (open: boolean) => void; onConfirm: () => Promise<void> }) {
  return (
    <ConfirmDialog
      open
      onOpenChange={onOpenChange}
      title="Release this week?"
      description="A released week cannot be taken back to draft. The kitchen cooks from it."
      confirmLabel="Release week"
      destructive={false}
      onConfirm={onConfirm}
    />
  );
}

const day = (date: string) => formatDay(fromIso(date));

/** One line per date and meal, naming the plans left without a dish. */
export function Gaps({ missing, released, inset }: { missing: Missing[]; released: boolean; inset?: boolean }) {
  const lines = new Map<string, string[]>();
  for (const m of missing) {
    const key = `${day(m.date)}, ${m.categoryLabel}`;
    lines.set(key, [...(lines.get(key) ?? []), m.planName]);
  }
  return (
    <section aria-label="Meals without a dish" className={`${inset ? "mx-3 mb-3" : "mx-4"} grid gap-2 rounded-xl border bg-card p-4 text-sm`}>
      <p className="font-medium text-warn">{released ? "These meals have no dish, so orders on them are not served." : "This week cannot be released: these meals have no dish."}</p>
      <ul className="grid gap-1">
        {[...lines].map(([where, plans]) => (
          <li key={where}>
            {where}: no dish for {plans.join(", ")}
          </li>
        ))}
      </ul>
    </section>
  );
}
