import { Combobox, ComboboxInput, ComboboxList, ComboboxOption } from "@foundry/ui/admin/combobox";
import { useEffect, useState } from "react";
import { errorText } from "../../lib/error-copy";
import { addMenuItemFn, menuDishesFn, replaceMenuItemFn } from "../../lib/menu/menu.fns";
import type { CategoryDish, MenuItemRow } from "../../lib/menu/service";
import { formatDay, fromIso } from "../../lib/plan-builder";
import { Choice, Field } from "../customers/forms";
import { FormDialog } from "../page/form-dialog";

// The menu's refusal codes. The shared copy for `duplicate` and `invalid` is about other things.
export const MENU_ERRORS: Record<string, string> = {
  exists: "This week is already filled.",
  no_delivery_days: "This week has no delivery day, so there is nothing to fill.",
  released: "This week is already released.",
  incomplete: "Not released. Some meals have no dish; they are listed below.",
  duplicate: "That dish is already on this day.",
  invalid: "That dish is retired.",
};

export function AddDishDialog({
  date,
  categories,
  items,
  replacing,
  description,
  onClose,
}: {
  date: string;
  categories: { key: string; label: string }[];
  items: { category: string; dishId: string }[];
  replacing?: MenuItemRow;
  description?: string;
  onClose: () => void;
}) {
  const [category, setCategory] = useState("");
  const [dishId, setDishId] = useState("");
  // Kept with its category, so a slow answer for the previous one is never shown.
  const [loaded, setLoaded] = useState<{ category: string; dishes: CategoryDish[]; error?: string } | null>(null);
  const activeCategory = replacing?.category ?? category;
  const current = loaded?.category === activeCategory ? loaded : null;

  useEffect(() => {
    if (!replacing) return;
    let cancelled = false;
    setDishId("");
    setLoaded(null);
    menuDishesFn({ data: { category: replacing.category } }).then(
      (dishes) => {
        if (!cancelled) setLoaded({ category: replacing.category, dishes: dishes ?? [] });
      },
      (err) => {
        if (!cancelled) setLoaded({ category: replacing.category, dishes: [], error: errorText(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [replacing?.id, replacing?.category]);

  async function pick(key: string) {
    setCategory(key);
    setDishId("");
    setLoaded(null);
    try {
      setLoaded({ category: key, dishes: (await menuDishesFn({ data: { category: key } })) ?? [] });
    } catch (err) {
      setLoaded({ category: key, dishes: [], error: errorText(err) });
    }
  }

  const day = formatDay(fromIso(date));
  const options = (current?.dishes ?? []).filter((d) => !items.some((i) => i.category === activeCategory && i.dishId === d.id));
  const hint = !activeCategory ? "Pick a meal first" : !current ? "Loading…" : options.length ? "Search by name or code" : "No other dish for this meal";

  return (
    <FormDialog
      title={replacing ? `Change ${replacing.name} on ${day}` : `Add a dish to ${day}`}
      description={description}
      label={replacing ? "Change" : "Add"}
      success={replacing ? "Dish changed" : "Dish added"}
      onClose={onClose}
      run={async () => {
        if (!dishId) return { ok: false as const, code: "invalid", message: "Pick a dish." };
        const res = replacing
          ? await replaceMenuItemFn({ data: { id: replacing.id, dishId } })
          : await addMenuItemFn({ data: { date, dishId, slot: category } });
        return res.ok ? { ok: true as const } : { ok: false as const, code: res.code, message: MENU_ERRORS[res.code] };
      }}
    >
      {replacing ? null : (
        <Field id="mnu-category" label="Meal">
          <Choice id="mnu-category" value={category} onChange={pick} placeholder="Pick a meal" options={categories.map((c) => ({ value: c.key, label: c.label }))} />
        </Field>
      )}
      <Field id="mnu-dish" label="Dish">
        {/* Remounted per meal, so the box never keeps the name of the last meal's dish. */}
        <Combobox key={activeCategory} id="mnu-dish" placeholder={hint} disabled={!options.length} value={options.find((d) => d.id === dishId)?.code ?? null} onChange={(code) => setDishId(options.find((d) => d.code === code)?.id ?? "")}>
          <ComboboxInput />
          {/* In the flow: the dialog clips a floating list. */}
          <ComboboxList className="static max-h-52" emptyMessage="No dish matches.">
            {options.map((d) => (
              <ComboboxOption key={d.id} value={d.code}>
                {d.name} · {d.veg ? "Veg" : "Non-veg"} · {d.code}
              </ComboboxOption>
            ))}
          </ComboboxList>
        </Combobox>
      </Field>
      {current?.error ? (
        <p role="alert" className="text-sm text-destructive">
          {current.error}
        </p>
      ) : null}
    </FormDialog>
  );
}
