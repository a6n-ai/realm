import { sql } from "drizzle-orm";
import { c, check, defineTable, index, oneOf, unique } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { bookingsDef, studioSessionsDef } from "./studio";
import { usersDef } from "./auth";

export const DISCOUNT_SCOPES = ["all", "category", "session"] as const;
export type DiscountScope = (typeof DISCOUNT_SCOPES)[number];
export const discountScope = { enumValues: [...DISCOUNT_SCOPES] } as const;
/** One line taken off a booking. Positive dollars. `wallet` lines also record the coins spent. */
export type Adjustment = {
  kind: "discount" | "coupon" | "wallet";
  publicId: string;
  name: string;
  code?: string;
  amount: number;
  coins?: number;
};
/** Price snapshot written on the booking at creation. Never re-derived later. */
export type BookingPricing = {
  subtotal: number;
  adjustments: Adjustment[];
  discountTotal: number;
  taxTotal: number;
  total: number;
};
/** Automatic discount, no code. */
/** Typed-code coupon. `code` is stored trimmed and uppercase. */

export const couponRedemptionsDef = defineTable(
  "coupon_redemptions",
  {
    id: c.id("cpr"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    couponId: c.ref("coupon_id").notNull().references(() => couponsDef.columns.id),
    bookingId: c.ref("booking_id").notNull().references(() => bookingsDef.columns.id),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    amountApplied: c.decimal("amount_applied", 2).notNull(),
  },
  (d) => [
    unique("coupon_redemptions_coupon_booking_idx").on(d.couponId, d.bookingId),
    index("coupon_redemptions_coupon_user_idx").on(d.couponId, d.userId),
  ],
);

export const couponsDef = defineTable(
  "coupons",
  {
    id: c.id("cpn"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    code: c.string("code").notNull(),
    name: c.text("name").notNull(),
    percentOff: c.decimal("percent_off", 2),
    amountOff: c.decimal("amount_off", 2),
    minSubtotal: c.decimal("min_subtotal", 2),
    maxRedemptions: c.int("max_redemptions"),
    maxPerUser: c.int("max_per_user"),
    redemptionCount: c.int("redemption_count").notNull().default(0),
    allowedPaymentMethods: c.json<string[]>("allowed_payment_methods").notNull().$defaultFn(() => []),
    startsAt: c.time("starts_at"),
    expiresAt: c.time("expires_at"),
    stackable: c.bool("stackable").notNull().default(false),
    active: c.bool("active").notNull().default(true),
  },
  (d) => [
    unique("coupons_code_idx").on(d.code),
    check("coupons_one_value", (t) => sql`(${t.percentOff} IS NULL) <> (${t.amountOff} IS NULL)`),
  ],
);

export const discountsDef = defineTable(
  "discounts",
  {
    id: c.id("dsc"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    name: c.text("name").notNull(),
    scope: c.string("scope", 64).$type<"all" | "category" | "session">().notNull().default("all"),
    category: c.string("category", 64).$type<"kids" | "adults" | "birthday" | "school" | "drop_in" | "private" | "other">(),
    sessionId: c.ref("session_id").references(() => studioSessionsDef.columns.id),
    percentOff: c.decimal("percent_off", 2),
    amountOff: c.decimal("amount_off", 2),
    minSubtotal: c.decimal("min_subtotal", 2),
    startsAt: c.time("starts_at"),
    endsAt: c.time("ends_at"),
    stackable: c.bool("stackable").notNull().default(true),
    active: c.bool("active").notNull().default(true),
  },
  (d) => [
    check("discounts_scope_enum", (t) => oneOf(t.scope, ["all","category","session"])),
    check("discounts_category_enum", (t) => oneOf(t.category, ["kids","adults","birthday","school","drop_in","private","other"])),
    index("discounts_active_idx").on(d.active),
    check("discounts_one_value", (t) => sql`(${t.percentOff} IS NULL) <> (${t.amountOff} IS NULL)`),
    check("discounts_scope_target", (t) => sql`(${t.scope} = 'all' AND ${t.category} IS NULL AND ${t.sessionId} IS NULL)
        OR (${t.scope} = 'category' AND ${t.category} IS NOT NULL AND ${t.sessionId} IS NULL)
        OR (${t.scope} = 'session' AND ${t.sessionId} IS NOT NULL AND ${t.category} IS NULL)`),
  ],
);
