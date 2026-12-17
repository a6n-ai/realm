import { Button } from "@foundry/ui/admin/button";
import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../../lib/error-copy";
import { fillGapsFn, fillWeekFn, releaseWeekFn } from "../../lib/menu/menu.fns";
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

  async function act(weekStart: string, action: () => Promise<{ ok: true; added?: number; missing?: Missing[] } | { ok: false; code: string; missing?: Missing[] }>, success: string) {
    setError(null);
    setRefused(null);
    setPending(true);
    try {
      const res = await action();
      if (res.ok) toast.success(res.added === undefined ? success : res.added ? `Added ${res.added} ${res.added === 1 ? "dish" : "dishes"} to the menu` : "No dishes to add");
      else setError(MENU_ERRORS[res.code] ?? errorText(new Error(res.code)));
      if (res.missing?.length) setRefused({ weekStart, missing: res.missing });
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
    fillGaps: (weekStart: string) => act(weekStart, () => fillGapsFn({ data: { weekStart } }), ""),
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

const how = (m: Missing) => {
  if (m.fix === "repeat") return `Press Fill missing dishes. It repeats the ${m.categoryLabel} dishes this plan already has.`;
  if (m.fix === "recipe") return `Open Dishes, open a ${m.categoryLabel} dish and press Add recipe for ${m.planName}. Then press Fill missing dishes.`;
  return `Open Dishes, open a ${m.categoryLabel} dish and offer it to ${m.planName} with a recipe. Then press Fill missing dishes. If ${m.planName} should not have ${m.categoryLabel}, take it out of its meal sizes.`;
};
const what = (m: Missing) =>
  m.fix === "repeat" ? `${m.categoryLabel} has no dish on` : m.fix === "recipe" ? `no ${m.categoryLabel} dish has a recipe for this plan.` : `no ${m.categoryLabel} dish is offered to this plan.`;

/** What to tell staff after "Fill this week's menu" on a plan. */
export function planFillMessage(res: { ok: true; added: number; missing: Missing[] } | { ok: false; code: string }): { ok: boolean; text: string } {
  if (!res.ok) return { ok: false, text: res.code === "not_found" ? "This week's menu is not filled yet. Open Weekly Menus and press Fill week." : (MENU_ERRORS[res.code] ?? errorText(new Error(res.code))) };
  const added = res.added ? `Added ${res.added} ${res.added === 1 ? "dish" : "dishes"} to this week's menu.` : "";
  const gap = res.missing.find((m) => m.fix !== "repeat");
  if (gap) return { ok: false, text: [added, gap.planName + ":", what(gap), how(gap)].filter(Boolean).join(" ") };
  return { ok: true, text: added || "This week's menu already has this plan's dishes." };
}

/** One entry per plan, meal and cause, with the days it affects and what to do. */
export function Gaps({ missing, released, inset, pending, onFill }: { missing: Missing[]; released: boolean; inset?: boolean; pending?: boolean; onFill?: () => void }) {
  const list = (blocks: boolean) => {
    const lines = new Map<string, { first: Missing; dates: string[] }>();
    for (const m of missing.filter((x) => x.blocks === blocks)) {
      const key = `${m.planKey}/${m.category}/${m.fix}`;
      const line = lines.get(key) ?? { first: m, dates: [] };
      line.dates.push(day(m.date));
      lines.set(key, line);
    }
    return (
      <ul className="grid gap-3">
        {[...lines].map(([key, { first, dates }]) => (
          <li key={key} className="grid gap-0.5">
            <span>
              <span className="font-medium">{first.planName}:</span> {what(first)}{first.fix === "repeat" ? ` ${dates.join(", ")}.` : ""}
            </span>
            <span className="text-xs text-muted-foreground">{how(first)}</span>
          </li>
        ))}
      </ul>
    );
  };
  const blocking = missing.some((m) => m.blocks);
  const rest = missing.some((m) => !m.blocks);
  return (
    <section aria-label="Meals without a dish" className={`${inset ? "mx-3 mb-3" : "mx-4"} grid gap-4 rounded-xl border bg-card p-4 text-sm`}>
      {blocking ? (
        <div className="grid gap-3">
          <p className="font-medium text-warn">{released ? "These meals have no dish. Fix them so the kitchen can cook them." : "Fix these to release this week."}</p>
          {list(true)}
        </div>
      ) : null}
      {rest ? (
        <div className="grid gap-3">
          <p className="font-medium">{released ? "Not on this week's menu yet." : "Not on the menu yet. You can release the week without these and add them later."}</p>
          {list(false)}
        </div>
      ) : null}
      {onFill ? (
        <div>
          <Button variant="outline" disabled={pending} onClick={onFill}>Fill missing dishes</Button>
        </div>
      ) : null}
    </section>
  );
}
