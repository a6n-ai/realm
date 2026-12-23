import Link from "@/lib/web/link";
import { Button } from "@foundry/ui/button";

/** Menus are per food category; staff pick which one they are working in (default Indian). */
export function CategorySwitch({
  categories,
  value,
  basePath = "/dashboard/menus",
  keep = {},
}: {
  categories: { key: string; name: string }[];
  value: string;
  basePath?: string;
  /** Other query params carried across a switch (the labels page keeps its date and tab). */
  keep?: Record<string, string | undefined>;
}) {
  const hrefFor = (key: string) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(keep)) if (v) q.set(k, v);
    if (key !== "tiffin") q.set("category", key);
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  return (
    <nav aria-label="Menu category" className="flex flex-wrap gap-2">
      {categories.map((c) => (
        <Button key={c.key} size="sm" variant={c.key === value ? "default" : "outline"} aria-current={c.key === value ? "page" : undefined} render={<Link href={hrefFor(c.key)} />}>
          {c.name}
        </Button>
      ))}
    </nav>
  );
}
