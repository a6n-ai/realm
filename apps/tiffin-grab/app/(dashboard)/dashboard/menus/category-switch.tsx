import Link from "next/link";
import { Button } from "@foundry/ui/button";
import type { PlanType } from "@/db/schema/enums";

const CATEGORIES: { value: PlanType; label: string; href: string }[] = [
  { value: "tiffin", label: "Indian", href: "/dashboard/menus" },
  { value: "healthy", label: "Health", href: "/dashboard/menus?category=healthy" },
];

/** Menus are per category; staff pick which one they are working in (default Indian). */
export function CategorySwitch({ value }: { value: PlanType }) {
  return (
    <nav aria-label="Menu category" className="flex gap-2">
      {CATEGORIES.map((c) => (
        <Button key={c.value} size="sm" variant={c.value === value ? "default" : "outline"} aria-current={c.value === value ? "page" : undefined} render={<Link href={c.href} />}>
          {c.label}
        </Button>
      ))}
    </nav>
  );
}
