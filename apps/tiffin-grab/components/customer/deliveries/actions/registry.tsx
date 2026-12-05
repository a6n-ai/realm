import type { ComponentType } from "react";
import { AddressSheet } from "./address-sheet";
import type { TripAction } from "@/lib/deliveries/view";
import type { PlanView } from "@/lib/deliveries/view/adapter";
import { MealCountSheet } from "./meal-count-sheet";
import { MoveSheet } from "./move-sheet";
import { PickSheet } from "./pick-sheet";
import { SwapSheet } from "./swap-sheet";
import type { ActionSheetProps } from "./types";

export type { ActionSheetProps } from "./types";

export const ACTION_SHEETS: Record<TripAction, ComponentType<ActionSheetProps>> = {
  pick: PickSheet,
  swap: SwapSheet,
  move: MoveSheet,
  address: AddressSheet,
};

/** A meal plan chooses counts per dish; a day plan chooses dishes per item. */
export function pickSheetFor(plan: PlanView): ComponentType<ActionSheetProps & { staff?: boolean }> {
  return plan.ctx.quantity ? MealCountSheet : PickSheet;
}

export function ActionSheet({ action, ...props }: ActionSheetProps & { action: TripAction | null }) {
  if (!action) return null;
  const Sheet = action === "pick" ? pickSheetFor(props.plan) : ACTION_SHEETS[action];
  return <Sheet {...props} />;
}
