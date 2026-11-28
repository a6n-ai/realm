import Link from "next/link";
import { Button } from "@foundry/ui/button";

/** Menus are per food category; staff pick which one they are working in (default Indian). */
export function CategorySwitch({ categories, value }: { categories: { key: string; name: string }[]; value: string }) {
  return (
    <nav aria-label="Menu category" className="flex flex-wrap gap-2">
      {categories.map((c) => (
        <Button key={c.key} size="sm" variant={c.key === value ? "default" : "outline"} aria-current={c.key === value ? "page" : undefined} render={<Link href={c.key === "tiffin" ? "/dashboard/menus" : `/dashboard/menus?category=${encodeURIComponent(c.key)}`} />}>
          {c.name}
        </Button>
      ))}
    </nav>
  );
}
