import { formatAed } from "../plan-builder";
import { vatText } from "../vat";

export function estimateMessage({ name, planName, portion, meals, days, totalAed, vatBps = 0, link }: { name?: string; planName: string; portion: string; meals: string; days: number; totalAed: number; vatBps?: number; link: string }): string {
  const first = name?.trim().split(/\s+/)[0];
  return [
    `Hi${first ? ` ${first}` : ""}, here is your Gharka estimate.`,
    "",
    `${planName} plan, ${portion} portion`,
    `Meals: ${meals}`,
    `${days} days`,
    `Total: ${formatAed(totalAed)}`,
    ...(vatBps ? [vatText(totalAed, vatBps)] : []),
    "",
    "See your plan:",
    link,
  ].join("\n");
}
