"use client";

import type { ClientMealSizeView } from "@/lib/catalog/types";

type Item = ClientMealSizeView["items"][number];

// item.portion is formatted server-side (formatTuHuman), never a raw TU amount.

export function MealSizeItems({
  items,
  categoryLabels,
}: {
  items: ClientMealSizeView["items"];
  categoryLabels?: Record<string, string>;
}) {
  if (items.length === 0) return null;
  const label = (category: string) => categoryLabels?.[category] ?? category;

  // A row is one dish pick; different portions of a category are different containers and must not collapse.
  const groups = new Map<string, { category: string; portion: Item["portion"]; count: number }>();
  for (const item of items) {
    const key = `${item.category}|${item.portion ?? ""}`;
    const g = groups.get(key);
    if (g) g.count += 1;
    else groups.set(key, { category: item.category, portion: item.portion, count: 1 });
  }

  return (
    <p className="text-sm leading-snug text-pretty text-foreground/72">
      {[...groups].map(([key, g], i) => (
        <span key={key}>
          {i > 0 && <span aria-hidden className="text-muted-foreground"> · </span>}
          <span className="whitespace-nowrap">{itemLabel(g.count, label(g.category), g.portion)}</span>
        </span>
      ))}
    </p>
  );
}

/** A portion that already names the item stands alone. */
export function itemLabel(count: number, name: string, portion: string | null | undefined): string {
  const times = count > 1 ? `${count}× ` : "";
  const p = portion?.trim() ?? "";
  if (!p || /^1 units?$/i.test(p)) return `${times}${name}`;
  if (p.toLowerCase().endsWith(name.toLowerCase())) return `${times}${p}`;
  return `${times}${name} ${p}`;
}
