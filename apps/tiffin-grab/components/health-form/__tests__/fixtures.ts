import { categoryRules } from "@/lib/catalog/category-rules";
import type { ClientCatalogSnapshot } from "@/lib/catalog/types";
import { initialSelections } from "@/lib/wizard/selections";
import type { HealthFormProps } from "../use-health-form";

const size = (publicId: string, name: string, trial = false) => ({
  publicId, key: publicId, name, description: null, planKey: "healthy", tier: "medium", components: [],
  items: [{ name: "Chicken", category: "main", tuAmount: 1, planKey: "healthy", maxTuAmount: null, portion: null }],
  kcalMin: 400, kcalMax: 500, proteinG: null, carbsG: null, fatG: null, basePrice: 12, discountType: "none", discountValue: 0,
  trial, custom: false, priceable: true, servesWeekends: true, allowedDays: null,
});

const freq = (key: string, name: string, weekdays: string[]) => ({ publicId: key, key, name, daysPerWeek: weekdays.length, weekdays, foodCategory: "healthy" });

export const SUN_WED = freq("sun_wed", "Sunday and Wednesday", ["sun", "wed"]);
export const SUN = freq("sun", "Sunday only", ["sun"]);

export function healthCatalog(o: { frequencies?: ReturnType<typeof freq>[]; trial?: boolean } = {}): ClientCatalogSnapshot {
  return {
    foodCategories: [{ key: "healthy", name: "Health", template: "healthy", ordering: "quantity", minUnitsPerWeek: null, maxUnitsPerWeek: null, baseDeliveryCharge: null }],
    plans: [{ key: "healthy", publicId: "healthy", name: "Health plan", description: null, planType: "healthy", foodCategory: "healthy", offeredSlots: [], allowedStartDays: [] }],
    mealSizes: [size("msz_a", "Size A"), size("msz_b", "Size B"), ...(o.trial ? [size("msz_trial", "Trial size", true)] : [])],
    frequencies: o.frequencies ?? [SUN_WED, SUN],
    durations: [1, 2, 4].map((weeks) => ({ publicId: `w${weeks}`, weeks })),
    zones: [],
    timezone: "America/Toronto",
  } as unknown as ClientCatalogSnapshot;
}

export const releasedWeeks = ["2026-12-13", "2026-12-20", "2026-12-27"].map((weekStart) => ({
  weekStart,
  dishes: ["one", "two"].map((n, i) => ({ publicId: `d${i + 1}`, name: `Dish ${n}`, planKey: "healthy", photo: null, blurb: "" })),
}));

export function healthProps(o: Partial<HealthFormProps> = {}): HealthFormProps {
  const catalog = o.catalog ?? healthCatalog();
  return {
    catalog,
    rules: categoryRules(catalog, "healthy"),
    weeks: [],
    trial: null,
    initial: initialSelections,
    today: new Date("2026-12-07T00:00:00Z"),
    holidayDates: [],
    origin: "subscribe",
    closeHref: "/",
    freeDelivery: false,
    modes: [{ mode: "healthy", label: "Health" }, { mode: "tiffin", label: "Indian" }],
    ...o,
  };
}
