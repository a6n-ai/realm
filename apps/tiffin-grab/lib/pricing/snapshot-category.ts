import type { OrderPricingSnapshot } from "@/lib/pricing/types";

/** Snapshots written before food categories hold only `planType`, which equals the key of the two seeded categories. */
export const snapshotFoodCategory = (snap: Pick<OrderPricingSnapshot, "foodCategory" | "planType">) => snap.foodCategory ?? snap.planType;
