import { z } from "zod";

const aed = z.number().min(0).max(10_000_000);

export const monthlyCostsSchema = z.object({ marketingPerMonth: aed, salariesPerMonth: aed, otherPerMonth: aed });
export type MonthlyCosts = z.infer<typeof monthlyCostsSchema>;
