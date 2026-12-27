import type { PlanType } from "@/db/schema/enums";
import { TEMPLATES } from "@/lib/catalog/templates";
import { dietPlans } from "@/lib/catalog/types";

// Plans shown but not sold yet. Keyed here rather than on plans.active, because
// active=false drops the row from loadCatalogSnapshot entirely; the point is to
// advertise it. Remove the key to open the plan.
const COMING_SOON = new Set(["healthy"]);

type Plan = { key: string; name: string; description: string | null; planType: PlanType; mealStyle?: string | null };

// Snapshot plans are already active plans of active food categories (loadCatalogSnapshot); planType is the category template.
export const publicPlans = <P extends Plan>(plans: P[]) => dietPlans(plans).filter((p) => TEMPLATES[p.planType].listedOnMainSite || COMING_SOON.has(p.key));
export const isComingSoon = (key: string) => COMING_SOON.has(key);
