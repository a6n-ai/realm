import { Button } from "@foundry/ui/admin/button";
import { Combobox, ComboboxInput, ComboboxList, ComboboxOption } from "@foundry/ui/admin/combobox";
import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { recipeDishesFn, recipeSourceFn } from "../../lib/catalog/catalog.fns";
import type { RecipeDish } from "../../lib/catalog/service";
import { errorText } from "../../lib/error-copy";
import { Choice, Field } from "../customers/forms";

export type CopiedLine = { ingredientId: string; role: string; grams: string };
type Copy = { lines: CopiedLine[]; label: string; skipped: number };

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// Only pre-fills the dialog's lines; nothing is saved until the dialog's own Save.
export function RecipeCopy({
  dish,
  plan,
  plans,
  filled,
  onCopy,
}: {
  dish: { id: string; name: string; lines: { planKey: string }[] };
  plan: { key: string; name: string };
  plans: { key: string; name: string }[];
  /** The dialog already has typed lines, so a copy replaces them and asks first. */
  filled: boolean;
  onCopy: (lines: CopiedLine[]) => void;
}) {
  const [dishes, setDishes] = useState<RecipeDish[] | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [ask, setAsk] = useState<Copy | null>(null);

  useEffect(() => {
    let cancelled = false;
    recipeDishesFn().then(
      (list) => !cancelled && setDishes((list ?? []).filter((d) => d.id !== dish.id)),
      (err) => {
        if (cancelled) return;
        setDishes([]);
        setNote({ text: errorText(err), error: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [dish.id]);

  const nameOf = (key: string) => plans.find((p) => p.key === key)?.name ?? key;
  const otherPlans = plans.filter((p) => p.key !== plan.key && dish.lines.some((l) => l.planKey === p.key));
  const source = dishes?.find((d) => d.code === code);
  const sourcePlan = !source ? "" : source.planKeys.includes(picked) ? picked : source.planKeys.includes(plan.key) ? plan.key : source.planKeys[0];

  const commit = (c: Copy) => {
    onCopy(c.lines);
    setNote({ text: `Copied ${count(c.lines.length, "ingredient")} from ${c.label}.${c.skipped ? ` Skipped ${count(c.skipped, "retired ingredient")}.` : ""} Nothing is saved until you press Save.` });
  };

  async function copy(dishId: string, planKey: string, label: string) {
    setBusy(true);
    setNote(null);
    try {
      const rows = (await recipeSourceFn({ data: { dishId, planKey } })) ?? [];
      const usable = rows.filter((r) => !r.retired);
      if (!usable.length) return setNote({ text: rows.length ? `Every ingredient in ${label} is retired, so nothing was copied.` : `${label} has no recipe to copy.`, error: true });
      const next = { label, skipped: rows.length - usable.length, lines: usable.map((r) => ({ ingredientId: r.ingredientId, role: r.role, grams: String(r.gramsM) })) };
      if (filled) setAsk(next);
      else commit(next);
    } catch (err) {
      setNote({ text: errorText(err), error: true });
    } finally {
      setBusy(false);
    }
  }

  if (!otherPlans.length && !dishes?.length && !note) return null;
  return (
    <div className="grid gap-3 rounded-lg border p-3">
      {otherPlans.length ? (
        <div className="grid gap-2">
          <span className="text-sm font-medium">Copy from this dish&apos;s other plan</span>
          <div className="flex flex-wrap gap-2">
            {otherPlans.map((p) => (
              <Button key={p.key} type="button" variant="outline" size="sm" disabled={busy} prefix={<CopyIcon />} onClick={() => void copy(dish.id, p.key, `this dish's ${p.name} recipe`)}>
                {p.name}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {dishes?.length ? (
        <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <Field id="rc-copy-dish" label="Copy from another dish">
            <Combobox id="rc-copy-dish" placeholder="Search by name or code" value={code} onChange={(c) => setCode(c)}>
              <ComboboxInput />
              {/* In the flow: the dialog clips a floating list. */}
              <ComboboxList className="static max-h-52" emptyMessage="No dish with a recipe matches.">
                {dishes.map((d) => (
                  <ComboboxOption key={d.id} value={d.code}>
                    {d.name} · {d.code}
                  </ComboboxOption>
                ))}
              </ComboboxList>
            </Combobox>
          </Field>
          {source && source.planKeys.length > 1 ? (
            <Field id="rc-copy-plan" label="Plan">
              <Choice id="rc-copy-plan" value={sourcePlan} onChange={setPicked} placeholder="Plan" options={source.planKeys.map((k) => ({ value: k, label: nameOf(k) }))} />
            </Field>
          ) : null}
          <Button type="button" variant="outline" disabled={busy || !source} onClick={() => source && void copy(source.id, sourcePlan, `${source.name} (${nameOf(sourcePlan)})`)}>
            Copy recipe
          </Button>
        </div>
      ) : null}
      {note ? (
        <p role={note.error ? "alert" : "status"} className={note.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
          {note.text}
        </p>
      ) : null}
      {ask ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setAsk(null)}
          destructive={false}
          title="Replace the lines in this recipe?"
          description={`The ${plan.name} lines in the dialog are replaced by ${count(ask.lines.length, "line")} from ${ask.label}. Nothing is saved until you press Save.`}
          confirmLabel="Replace lines"
          onConfirm={async () => commit(ask)}
        />
      ) : null}
    </div>
  );
}
