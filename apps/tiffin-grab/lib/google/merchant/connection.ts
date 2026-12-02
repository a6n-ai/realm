import { z } from "zod";
import { integrationSlice, type SliceStores } from "@foundry/commons/plugin-kit";

export const MERCHANT_KEY = "googleMerchant";

const merchantSchema = z.object({
  installed: z.boolean().default(false),
  accountId: z.string().nullable().default(null),
  /** Full resource name of the API data source products are pushed into. */
  dataSource: z.string().nullable().default(null),
  /** Image URL per meal size key. Google refuses a product without one. */
  images: z.record(z.string(), z.string()).default({}),
  /** offerIds Google holds: what a later sync may have to delete. */
  pushed: z.array(z.string()).default([]),
  skipped: z.array(z.object({ key: z.string(), name: z.string(), reason: z.string() })).default([]),
  lastSyncAt: z.number().nullable().default(null),
  lastError: z.string().nullable().default(null),
});
export type MerchantConfig = z.infer<typeof merchantSchema>;

export const createMerchantSlice = (stores: SliceStores) => integrationSlice(MERCHANT_KEY, merchantSchema, stores);
export type MerchantSlice = ReturnType<typeof createMerchantSlice>;
