import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { Textarea } from "@foundry/ui/admin/textarea";
import { useState } from "react";
import { saveCategoryFn, saveProductFn } from "../../lib/catalog/catalog.fns";
import type { CategoryRow, ProductRow } from "../../lib/catalog/service";
import { Choice, Field } from "../page/fields";
import { FormDialog } from "../page/form-dialog";

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const price = (paise: number | null) => (paise === null ? "On request" : rupees.format(paise / 100));

function Active({ id, value, onChange, label }: { id: string; value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Label htmlFor={id} className="flex items-center gap-2 font-normal">
      <Checkbox id={id} checked={value} onCheckedChange={(v) => onChange(v === true)} />
      {label}
    </Label>
  );
}

export function CategoryDialog({ category, onClose }: { category?: CategoryRow; onClose: () => void }) {
  const [f, setF] = useState({ name: category?.name ?? "", blurb: category?.blurb ?? "", active: category?.active ?? true });
  return (
    <FormDialog
      title={category ? "Edit category" : "New category"}
      run={() => saveCategoryFn({ data: { id: category?.id, ...f } })}
      success={category ? "Category updated" : "Category added"}
      onClose={onClose}
    >
      <Field id="cat-name" label="Name">
        <Input id="cat-name" autoFocus required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      <Field id="cat-blurb" label="Short description (optional)">
        <Textarea id="cat-blurb" rows={2} maxLength={400} value={f.blurb} onChange={(e) => setF({ ...f, blurb: e.target.value })} />
      </Field>
      <Active id="cat-active" value={f.active} onChange={(active) => setF({ ...f, active })} label="Show on the shop" />
    </FormDialog>
  );
}

export function ProductDialog({ product, categories, defaultCategoryId, onClose }: { product?: ProductRow; categories: CategoryRow[]; defaultCategoryId?: string; onClose: () => void }) {
  const [f, setF] = useState({
    name: product?.name ?? "",
    categoryId: product?.categoryId ?? defaultCategoryId ?? categories[0]?.id ?? "",
    description: product?.description ?? "",
    // Whole rupees in the form; stored as paise. Blank means made to order.
    price: product?.price == null ? "" : String(product.price / 100),
    occasions: product?.occasions ?? "",
    active: product?.active ?? true,
  });
  return (
    <FormDialog
      title={product ? "Edit product" : "New product"}
      run={() => saveProductFn({ data: { id: product?.id, ...f, price: f.price.trim() === "" ? null : Math.round(Number(f.price) * 100) } })}
      success={product ? "Product updated" : "Product added"}
      onClose={onClose}
    >
      <Field id="prd-name" label="Name">
        <Input id="prd-name" autoFocus required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="prd-category" label="Category">
          <Choice id="prd-category" value={f.categoryId} options={categories.map((c) => ({ value: c.id, label: c.name }))} onChange={(categoryId) => setF({ ...f, categoryId })} placeholder="Pick one" />
        </Field>
        <Field id="prd-price" label="Price in rupees (blank: on request)">
          <Input id="prd-price" type="number" inputMode="decimal" min={0} max={1000000} step="1" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
        </Field>
      </div>
      <Field id="prd-description" label="Description">
        <Textarea id="prd-description" rows={3} maxLength={2000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Field>
      <Field id="prd-occasions" label="Occasions, separated by commas">
        <Input id="prd-occasions" maxLength={200} value={f.occasions} onChange={(e) => setF({ ...f, occasions: e.target.value })} placeholder="wedding, diwali, housewarming" />
      </Field>
      <Active id="prd-active" value={f.active} onChange={(active) => setF({ ...f, active })} label="Show on the shop" />
    </FormDialog>
  );
}
