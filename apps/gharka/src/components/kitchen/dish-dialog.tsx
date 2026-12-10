import { Checkbox } from "@foundry/ui/checkbox";
import { Input } from "@foundry/ui/input";
import { Textarea } from "@foundry/ui/textarea";
import { useState } from "react";
import { createDishFn, updateDishFn } from "../../lib/catalog/catalog.fns";
import { SLOTS } from "../../lib/kitchen/service";
import { Choice, Field } from "../customers/forms";
import { FormDialog } from "../page/form-dialog";

type Dish = { id: string; name: string; category: string | null; slot: string; veg: boolean; region: string | null; description: string | null; image: string | null; active: boolean };

/** New dish, or edit one when `dish` is given. */
export function DishDialog({ dish, onClose, onCreated }: { dish?: Dish; onClose: () => void; onCreated?: (code: string) => void }) {
  const [form, setForm] = useState({
    name: dish?.name ?? "",
    category: dish?.category ?? SLOTS.find((s) => s.code === dish?.slot)?.key ?? SLOTS[0].key,
    veg: dish?.veg ?? false,
    region: dish?.region ?? "",
    description: dish?.description ?? "",
    image: dish?.image ?? "",
    active: dish?.active ?? true,
  });
  const set = (k: "name" | "region" | "description" | "image") => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const fields = {
    name: form.name,
    category: form.category,
    veg: form.veg,
    region: form.region || undefined,
    description: form.description || undefined,
    image: form.image.trim() || undefined,
  };
  return (
    <FormDialog<{ ok: true; code?: string }>
      title={dish ? `Edit ${dish.name}` : "New dish"}
      description={dish ? undefined : "Next, save a recipe for each plan that gets it, then add the plans."}
      label={dish ? "Save" : "Add dish"}
      run={() => (dish ? updateDishFn({ data: { id: dish.id, ...fields, active: form.active } }) : createDishFn({ data: fields }))}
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
          <Choice id="dsh-category" value={form.category} onChange={(category) => setForm({ ...form, category })} placeholder="Category" options={SLOTS.map((s) => ({ value: s.key, label: s.label }))} />
        </Field>
        <Field id="dsh-region" label="Region (optional)">
          <Input id="dsh-region" maxLength={32} value={form.region} onChange={set("region")} />
        </Field>
      </div>
      <Field id="dsh-description" label="Description (optional)">
        <Textarea id="dsh-description" rows={3} maxLength={2000} value={form.description} onChange={set("description")} />
      </Field>
      <Field id="dsh-image" label="Image link (optional)">
        <Input id="dsh-image" type="url" pattern="https://.*" title="A link starting with https://" maxLength={2000} value={form.image} onChange={set("image")} />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={form.veg} onCheckedChange={(v) => setForm({ ...form, veg: v === true })} />
        Vegetarian
      </label>
      {dish ? (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v === true })} />
          Active (switched-off dishes are left off menus)
        </label>
      ) : null}
    </FormDialog>
  );
}
