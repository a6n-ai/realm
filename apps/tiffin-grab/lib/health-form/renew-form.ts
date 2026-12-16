import type { PlanType } from "@/db/schema/enums";
import { formKind } from "@/lib/health-form/meal-form";
import { currentMode } from "@/lib/mode/current-mode";
import { cache } from "@/lib/runtime/request-cache";

/** The mode /me/renew shows and which form it mounts: meal templates get the Health form, the rest the wizard. */
export const renewForm = cache(async (userId: bigint): Promise<{ mode: PlanType; kind: "health" | "wizard" }> => {
  const mode = await currentMode(userId);
  return { mode, kind: formKind(mode) };
});
