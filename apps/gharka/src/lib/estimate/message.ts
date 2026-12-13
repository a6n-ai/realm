import { formatAed } from "../plan-builder";

export function estimateMessage({ name, planName, portion, meals, days, totalAed, link }: { name?: string; planName: string; portion: string; meals: string; days: number; totalAed: number; link: string }): string {
  const first = name?.trim().split(/\s+/)[0];
  return [
    `Hi${first ? ` ${first}` : ""}, here is your Gharka estimate.`,
    "",
    `${planName} plan, ${portion} portion`,
    `Meals: ${meals}`,
    `${days} days`,
    `Total: ${formatAed(totalAed)}`,
    "",
    "See your plan:",
    link,
  ].join("\n");
}
