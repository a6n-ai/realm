import { z } from "zod";
import { integrationSlice, type SliceStores } from "@foundry/commons/plugin-kit";
import { storeSchema } from "./store-settings";

export const MERCHANT_KEY = "googleMerchant";

const merchantSchema = z.object({
  installed: z.boolean().default(false),
  accountId: z.string().nullable().default(null),
  /** Full resource name of the API data source products are pushed into. */
  dataSource: z.string().nullable().default(null),
  /** offerIds Google holds: what a later sync may have to delete. */
  pushed: z.array(z.string()).default([]),
  /** Store-level values an admin changed; blank keeps the default (store-settings.ts). */
  store: storeSchema.default({}),
  /** When each store section was last saved, by area: a section saved after it was sent has changes Google lacks. */
  storeSavedAt: z.record(z.string(), z.number()).default({}),
  /** When each store setting was last pushed to Merchant Center, by area. */
  pushedAt: z.record(z.string(), z.number()).default({}),
  /** What the latest sync did, line by line; the settings page shows it while the sync runs. */
  syncLog: z.array(z.object({ at: z.number(), text: z.string() })).default([]),
  /** Set while a sync is running. */
  syncStartedAt: z.number().nullable().default(null),
  lastSyncAt: z.number().nullable().default(null),
  lastError: z.string().nullable().default(null),
});
export type MerchantConfig = z.infer<typeof merchantSchema>;

export const createMerchantSlice = (stores: SliceStores) => integrationSlice(MERCHANT_KEY, merchantSchema, stores);
export type MerchantSlice = ReturnType<typeof createMerchantSlice>;
