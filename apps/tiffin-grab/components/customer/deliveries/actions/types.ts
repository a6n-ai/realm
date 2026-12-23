import type { Trip } from "@/lib/deliveries/view";
import type { Agenda } from "@/lib/deliveries/view/week";
import type { PlanView } from "@/lib/deliveries/view/adapter";
import type { SheetUi } from "./sheet-ui";

export type ActionSheetProps = {
  /** Pause is not a trip action, so it may mount without one. */
  trip: Trip;
  plan: PlanView;
  day?: string;
  open: boolean;
  /** With a message the shell toasts it and refreshes; call right after a successful commit. */
  onDone: (message?: string) => void;
  /** Keeps the sheet open (swap stacks several changes). */
  onChanged?: (message: string) => void;
  agenda?: Agenda;
  ui?: Partial<SheetUi>;
};
