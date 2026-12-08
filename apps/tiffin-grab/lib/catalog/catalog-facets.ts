import type { FacetDef } from "@foundry/design-system";
import type { ResourceDef } from "./resource-config";

/**
 * Filter spec per resource, derived from its own field definitions so every
 * catalog page gets the same facet bar the orders and inquiries lists use
 * instead of a bespoke one each.
 *
 * - search over the text fields (plus `key` for keyed resources)
 * - a status pill pair, since every resource has a retire/restore state
 * - a `multi` facet for any select/multiselect field with resolvable options
 */
export function catalogFacets(def: ResourceDef, dynamicOptions: Record<string, { value: string; label: string }[]>): FacetDef[] {
  const spec: FacetDef[] = [];

  const searchFields = def.fields.filter((f) => f.type === "text").map((f) => f.key);
  if (def.keyed) searchFields.unshift("key");
  if (searchFields.length) spec.push({ kind: "search", fields: searchFields });

  spec.push({
    kind: "pills",
    field: "status",
    label: "Status",
    options: [
      { value: "active", label: "Active" },
      { value: "retired", label: "Retired" },
    ],
  });

  for (const f of def.fields) {
    if (f.type !== "select" && f.type !== "multiselect") continue;
    // targetId holds a bigint soft ref, not the publicId the options carry.
    if (f.optionsSource === "discount-targets") continue;
    const options = dynamicOptions[f.key] ?? f.options?.map((o) => ({ value: o, label: f.optionLabels?.[o] ?? o }));
    if (options?.length) spec.push({ kind: "multi", field: f.key, label: f.label, options });
  }
  return spec;
}
