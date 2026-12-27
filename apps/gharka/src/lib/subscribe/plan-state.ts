import type { MyPlan } from "./customer";

type Shown = Pick<MyPlan, "id" | "status" | "over" | "startDate" | "lastDate">;

/** The plan to open first: the running one, else the newest that was not cancelled. Plans come newest first. */
export const currentPlan = <T extends Shown>(plans: T[]): T | undefined => plans.find((p) => p.status === "active" && !p.over) ?? plans.find((p) => p.status !== "cancelled") ?? plans[0];

/** The plan that follows this one, so the customer is not asked to renew what they have already renewed. One that ran beside it does not count. */
export const planAfter = <T extends Shown>(plans: T[], plan: T): T | undefined =>
  plans.filter((p) => p.id !== plan.id && !p.over && (p.status === "active" || p.status === "pending") && p.startDate > (plan.lastDate ?? plan.startDate)).at(-1);

const RENEW_SOON_DAYS = 7;

/** A running plan in its last week. */
export const endsSoon = (plan: Shown, today: string) =>
  plan.status === "active" && !plan.over && Boolean(plan.lastDate) && (Date.parse(plan.lastDate!) - Date.parse(today)) / 86_400_000 <= RENEW_SOON_DAYS;
