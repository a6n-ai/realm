import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { dishes, plans } from "@/db/schema";
import { scopedTo } from "@/lib/catalog/load";
import { dishPhoto } from "@/lib/landing/health-photos";

export interface HealthDish {
  id: string;
  name: string;
  blurb: string;
  macros: { kcal: number; protein: number; carbs: number; fat: number } | null;
  allergens: string[];
  /** Public URL of the dish's uploaded photo, else the bundled one, else null. */
  photo: string | null;
}

// The catalogue's one line: "720 cal · 47g protein · 89g carbs · 18g fat · Contains: Milk, Wheat". Either half may be missing.
const MACROS = /(\d+)\s*cal\s*·\s*(\d+)\s*g protein\s*·\s*(\d+)\s*g carbs\s*·\s*(\d+)\s*g fat/i;
const CONTAINS = /Contains:\s*(.+)$/i;

/** Splits a dish description into the blurb and the macro/allergen line staff paste under it. */
export function parseDishDescription(description: string | null): Pick<HealthDish, "blurb" | "macros" | "allergens"> {
  const lines = (description ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const last = lines.at(-1) ?? "";
  const m = MACROS.exec(last);
  const c = CONTAINS.exec(last);
  if (!m && !c) return { blurb: lines.join(" "), macros: null, allergens: [] };
  return {
    blurb: lines.slice(0, -1).join(" "),
    macros: m ? { kcal: Number(m[1]), protein: Number(m[2]), carbs: Number(m[3]), fat: Number(m[4]) } : null,
    allergens: c ? c[1]!.split(",").map((a) => a.trim()).filter(Boolean) : [],
  };
}

/** The calorie and allergen lines an app dish card shows. */
export function dishFactLines(description: string | null): string[] {
  const { macros: m, allergens } = parseDishDescription(description);
  return [
    ...(m ? [`${m.kcal} kcal · ${m.protein} g protein · ${m.carbs} g carbs · ${m.fat} g fat`] : []),
    ...(allergens.length ? [`Contains ${allergens.join(", ")}`] : []),
  ];
}

// shortcut: name-matched fallback until every Health dish has an uploaded image; delete public/landing/health dish webps after
export const healthDishPhoto = (image: { url?: string } | null, name: string): string | null => image?.url ?? dishPhoto(name);

export async function loadHealthDishes(orgId: string | null): Promise<HealthDish[]> {
  const rows = await db
    .select({ publicId: dishes.publicId, name: dishes.name, description: dishes.description, image: dishes.image })
    .from(dishes)
    .innerJoin(plans, eq(plans.id, dishes.planId))
    .where(and(eq(plans.foodCategory, "healthy"), eq(plans.active, true), eq(dishes.active, true), scopedTo(dishes.organizationId, orgId)))
    .orderBy(asc(dishes.id));
  return rows.map((r) => ({ id: r.publicId, name: r.name, photo: healthDishPhoto(r.image, r.name), ...parseDishDescription(r.description) }));
}
