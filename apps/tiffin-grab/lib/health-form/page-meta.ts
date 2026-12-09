import { cache } from "@/lib/runtime/request-cache";
import type { Metadata } from "@/lib/web/metadata";
import { BRAND_NAME, HEALTH_BRAND_NAME } from "@/lib/brand";
import type { PlanType } from "@/db/schema/enums";
import { formKind } from "@/lib/health-form/meal-form";
import { parseMode } from "@/lib/mode/cookie";
import { currentMode } from "@/lib/mode/current-mode";

const WIZARD = {
  title: `Build your tiffin plan | ${BRAND_NAME}`,
  description: "Pick your diet, meal size, add-ons, delivery days and weeks, and see the total before you pay.",
};
const HEALTH = {
  title: `Build your meal plan | ${HEALTH_BRAND_NAME}`,
  description: "Pick your meal size, meals a week, delivery days and weeks, and see the total before you pay.",
};

export const subscribeMeta = (mode: PlanType | null): { title: string; description: string } => (formKind(mode) === "health" ? HEALTH : WIZARD);

export const wizardPlanType = (mode: PlanType | null | undefined): PlanType => (mode && formKind(mode) === "wizard" ? mode : "tiffin");

/**
 * A quote link carries no ?mode=. When it quotes an open plan of another mode than the cookie's (none means Indian),
 * the same query naming that mode, else null.
 * Redirecting to it (not just rendering it) lets the front door write the cookie, so the layout, /checkout and /me/renew agree.
 */
export function quoteModeQuery(
  catalog: { plans: readonly { key: string; planType: PlanType }[]; mealSizes: readonly { planKey: string }[] },
  params: Record<string, string | undefined>,
  cookie: PlanType | null,
): string | null {
  if (parseMode(params.mode)) return null;
  const type = catalog.plans.find((p) => p.key === params.p)?.planType;
  if (!type || type === (cookie ?? "tiffin")) return null;
  if (!catalog.plans.some((p) => p.planType === type && catalog.mealSizes.some((m) => m.planKey === p.key))) return null;
  return `?${new URLSearchParams({ ...(params as Record<string, string>), mode: type })}`;
}

/** Empty for the wizard: /me/renew then keeps the title it inherits from the root layout. */
export const renewMeta = (kind: "health" | "wizard"): Metadata => (kind === "health" ? HEALTH : {});

/** Health first, so the Health form's step-1 switch reads Health | Indian; only templates with something to sell. */
export const modeOptions = (open: readonly PlanType[]): { mode: PlanType; label: string }[] =>
  [{ mode: "healthy" as const, label: "Health" }, { mode: "tiffin" as const, label: "Indian" }].filter((o) => open.includes(o.mode));

/** The mode /me/renew shows and which form it mounts: meal templates get the Health form, the rest the wizard. */
export const renewForm = cache(async (userId: bigint): Promise<{ mode: PlanType; kind: "health" | "wizard" }> => {
  const mode = await currentMode(userId);
  return { mode, kind: formKind(mode) };
});
