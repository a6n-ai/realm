import type { ReactNode } from "react";
import { Info } from "lucide-react";
import type { SubSummary } from "@/lib/deliveries/customer-deliveries.service.d1";

export type CurrentPlanSummary = Pick<
  SubSummary,
  "planName" | "mealSizeName" | "daysPerWeek" | "status" | "startDate"
>;

export function CurrentPlanHint({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted-foreground flex items-start gap-2 text-footnote text-pretty">
      <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
