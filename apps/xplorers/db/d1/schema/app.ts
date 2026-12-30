import { c, defineTable } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";

import type { PaymentConfig } from "@foundry/payments";
import type { PriceTable } from "@/lib/pricing/types";

export type DiscountSettings = { maxDiscountPct: number };

export const appDef = defineTable(
  "app",
  {
    id: c.id("aps"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    timezone: c.text("timezone").notNull().default("America/Toronto"),
    currency: c.text("currency").notNull().default("CAD"),
    paymentConfig: c.json<PaymentConfig>("payment_config"),
    integrationsConfig: c.json<Record<string, unknown>>("integrations_config"),
    discountSettings: c.json<DiscountSettings>("discount_settings"),
    maxWalletBalance: c.int("max_wallet_balance"),
    defaultPrices: c.json<PriceTable>("default_prices"),
  },
);
