"use client";

import { Filters, type Filter, type FilterFieldConfig } from "@foundry/design-system/filters/reui";

const noop = () => {};

export function FilterBarSkeleton({ labels }: { labels: readonly string[] }) {
  // The extra unpinned field keeps Add Filter, which hides once every field has a chip.
  const fields: FilterFieldConfig<string>[] = [...labels, "Filter"].map((label, i) => ({
    key: `f${i}`,
    label,
    type: "multiselect",
    options: [],
  }));
  const filters: Filter<string>[] = labels.map((_, i) => ({
    id: `f${i}`,
    field: `f${i}`,
    operator: "is_any_of",
    values: [],
    pinned: true,
  }));
  return <Filters<string> filters={filters} fields={fields} onChange={noop} size="sm" allowMultiple={false} />;
}
