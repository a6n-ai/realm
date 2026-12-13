import { z } from "zod";

const count = z.coerce.number().int().min(0).max(1_000_000);
const subtotalAed = z.coerce.number().min(0).max(1_000_000);

export const giveCoinsSchema = z.object({
  customerId: z.string().min(1),
  coins: count.min(1),
  direction: z.enum(["give", "take"]),
  // Every manual movement says why.
  note: z.string().trim().min(1).max(500),
});
export type GiveCoinsInput = z.infer<typeof giveCoinsSchema>;

export const coinSettingsSchema = z.object({
  coinValueFils: z.coerce.number().int().min(1).max(10_000),
  // A percent with two decimals; stored as basis points.
  coinEarnPct: z.coerce.number().min(0).max(100).multipleOf(0.01),
  // Whole percent, never all of an order.
  coinMaxPct: z.coerce.number().int().min(0).max(99),
  referrerCoins: count,
  friendCoins: count,
  maxPerReferrer: count.nullable(),
});
export type CoinSettings = z.infer<typeof coinSettingsSchema>;

export const coinListSchema = z.object({
  q: z.string().trim().max(100).optional(),
  customerId: z.string().max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type CoinListInput = z.infer<typeof coinListSchema>;

export const customerCoinsSchema = z.object({ customerId: z.string().min(1), subtotalAed });
export const myUsableCoinsSchema = z.object({ subtotalAed });
export const referralOfferSchema = z.object({ code: z.string().max(32).optional() });
