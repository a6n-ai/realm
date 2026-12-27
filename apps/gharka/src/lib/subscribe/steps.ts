export const STEP_NAMES = ["Plan", "Meals", "Dates", "Account", "Delivery", "Payment"] as const;

/** Whether a tap on step `n` of the progress bar may open it. */
export function canOpenStep(n: number, s: { step: number; ordered: boolean; priced: boolean; signedIn: boolean; hasDetails: boolean }): boolean {
  // Leaving a saved order would start a second one.
  if (s.ordered || n === s.step) return false;
  if (n <= 3) return true;
  if (!s.priced) return false;
  if (n === 4) return !s.signedIn;
  if (n === 5) return s.signedIn;
  // From Delivery the form's own button leads on, as it saves what was typed.
  return s.signedIn && s.hasDetails && s.step !== 5;
}
