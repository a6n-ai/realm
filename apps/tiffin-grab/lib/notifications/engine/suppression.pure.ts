import { suppressionKind } from "@relay/engine";

/**
 * Staff may clear provider feedback and their own blocks. A recipient's own
 * opt-out (unsubscribe link, SMS STOP) is theirs to reverse, and a reason we do
 * not recognise is never clearable.
 */
export function canClearSuppression(reason: string): boolean {
  const kind = suppressionKind(reason);
  return kind === "bounce" || kind === "complaint" || kind === "manual";
}

// Same rule as /^[^\s@]+@[^\s@]+\.[^\s@]+$/ without a backtracking regex: linear on any input.
export function isEmailAddress(value: string): boolean {
  if (/\s/.test(value)) return false;
  const at = value.indexOf("@");
  if (at < 1 || at !== value.lastIndexOf("@")) return false;
  return value.slice(at + 1).slice(1, -1).includes(".");
}
