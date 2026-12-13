import { z } from "zod";

const aed = z.coerce.number().positive().max(100_000).multipleOf(0.01);

export const adjustWalletSchema = z.object({
  customerId: z.string().min(1),
  direction: z.enum(["credit", "debit"]),
  amountAed: aed,
  // Every manual movement says why: it is the only record of a goodwill credit.
  note: z.string().trim().min(1).max(500),
});
export type AdjustWalletInput = z.infer<typeof adjustWalletSchema>;

export const payFromWalletSchema = z.object({ orderId: z.string().min(1), amountAed: aed });
export const walletCustomerSchema = z.object({ customerId: z.string().min(1) });
// A debit never takes a balance below zero, so nobody can be owing.
export const WALLET_BALANCES = ["credit", "zero"] as const;

export const walletListSchema = z.object({
  q: z.string().trim().max(100).optional(),
  balance: z.enum(WALLET_BALANCES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1),
});
export type WalletListInput = z.infer<typeof walletListSchema>;
