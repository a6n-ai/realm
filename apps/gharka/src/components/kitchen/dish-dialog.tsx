import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Textarea } from "@foundry/ui/admin/textarea";
import { useState } from "react";
import { createDishFn, updateDishFn } from "../../lib/catalog/catalog.fns";
import type { CategoryOption } from "../../lib/kitchen/service";
import { Choice, Field } from "../customers/forms";
import { ImageField } from "../files/image-field";
import { FormDialog } from "../page/form-dialog";

type Dish = { id: string; name: string; category: string | null; slot: string; veg: boolean; region: string | null; description: string | null; image: string | null; cycleDay: number; active: boolean };

/** New dish, or edit one when `dish` is given. */
export function DishDialog({ dish, categories, cycleDays, onClose, onCreated }: { dish?: Dish; categories: CategoryOption[]; cycleDays: number; onClose: () => void; onCreated?: (code: string) => void }) {
  const current = dish?.category ?? undefined;
  // A retired meal is not offered, except to the dish already in it.
  const offered = categories.filter((c) => c.active || c.key === current);
  const [form, setForm] = useState({
    name: dish?.name ?? "",
    category: current ?? offered[0]?.key ?? "",
    veg: dish?.veg ?? false,
    region: dish?.region ?? "",
    description: dish?.description ?? "",
    image: dish?.image ?? "",
    cycleDay: dish?.cycleDay ? String(dish.cycleDay) : "",
    active: dish?.active ?? true,
  });
  const set = (k: "name" | "region" | "description" | "cycleDay") => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const fields = {
    name: form.name,
    category: form.category,
    veg: form.veg,
    region: form.region || undefined,
    description: form.description || undefined,
    image: form.image.trim() || undefined,
    cycleDay: form.cycleDay ? Number(form.cycleDay) : undefined,
  };
  const noCategory = offered.length ? null : "No category is active. Restore one in the Categories tab.";
  return (
    <FormDialog<{ ok: true; code?: string }>
      title={dish ? `Edit ${dish.name}` : "New dish"}
      description={noCategory ?? (dish ? undefined : "Next, save a recipe for each plan that gets it, then add the plans.")}
      label={dish ? "Save" : "Add dish"}
      run={async () => {
        if (noCategory) return { ok: false, code: "invalid", message: noCategory };
        return dish ? updateDishFn({ data: { id: dish.id, ...fields, active: form.active } }) : createDishFn({ data: fields });
      }}
      success={dish ? "Dish saved" : "Dish added"}
      done={(res) => {
        onClose();
        if (res.code) onCreated?.(res.code);
      }}
      onClose={onClose}
    >
      <Field id="dsh-name" label="Name">
        <Input id="dsh-name" required maxLength={128} value={form.name} onChange={set("name")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="dsh-category" label="Category">
          <Choice id="dsh-category" value={form.category} onChange={(category) => setForm({ ...form, category })} placeholder="Category" options={offered.map((c) => ({ value: c.key, label: c.label }))} />
        </Field>
        <Field id="dsh-region" label="Region (optional)">
          <Input id="dsh-region" maxLength={32} value={form.region} onChange={set("region")} />
        </Field>
      </div>
      <Field id="dsh-cycle-day" label={`Cycle day (optional, 1 to ${cycleDays})`}>
        <Input id="dsh-cycle-day" type="number" inputMode="numeric" step={1} min={1} max={cycleDays} value={form.cycleDay} onChange={set("cycleDay")} />
      </Field>
      <Field id="dsh-description" label="Description (optional)">
        <Textarea id="dsh-description" rows={3} maxLength={2000} value={form.description} onChange={set("description")} />
      </Field>
      <Field id="dsh-image" label="Image (optional)">
        <ImageField id="dsh-image" area="dishes" value={form.image} onChange={(image) => setForm({ ...form, image })} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={form.veg} onCheckedChange={(v) => setForm({ ...form, veg: v === true })} />
        Vegetarian
      </label>
      {dish ? (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v === true })} />
          Active (retired dishes are left off menus)
        </label>
      ) : null}
    </FormDialog>
  );
}
