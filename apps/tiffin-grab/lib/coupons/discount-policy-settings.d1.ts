import type { DiscountPolicy } from "@/db/schema/types";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { couponKind } from "@/db/d1/schema/coupons";

// Every kind honored; the rep daily allowance is off until an admin opts in.
const DEFAULT: DiscountPolicy = {
  enabledKinds: [...couponKind.enumValues],
  repDaily: { enabled: false, defaultCapPct: 0, defaultCapAmount: 0, defaultDailyUses: 1, codeValidityHours: 48, perRep: {} },
};

export async function getDiscountPolicyD1(db: Db): Promise<DiscountPolicy> {
  const [row] = await db.select({ dp: s.app.discountPolicy }).from(s.app).limit(1);
  const dp = (row?.dp as Partial<DiscountPolicy> | null) ?? {};
  return { enabledKinds: dp.enabledKinds ?? [...DEFAULT.enabledKinds], repDaily: { ...DEFAULT.repDaily, ...(dp.repDaily ?? {}) } };
}
