import { c, check, defineTable, index, oneOf, unique } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { usersDef } from "./auth";
import { bookingsDef } from "./studio";

/**
 * Unified app-wide event catalog. Wallet payouts AND notification templates key
 * off this single enum (same pattern as tiffin-grab). An event need
 * not have a payout or a template — each subsystem uses the subset that applies.
 * first_booking is the welcome bonus: once per family, on their first paid booking.
 */
export const APP_EVENTS = [
  "booking_paid",
  "first_booking",
  "birthday_booking",
  "manual_adjustment",
  "wallet_credited",
  "ticket_created",
  "ticket_reply",
  "ticket_resolved",
  "friend_request",
  "friend_accepted",
  "staff_invitation",
] as const;
export type AppEvent = (typeof APP_EVENTS)[number];
export const appEvent = { enumValues: [...APP_EVENTS] } as const;
// Bookings are xplorers' orders: wallet_ledger.order_id points at bookings.id.

export const coinRateDef = defineTable(
  "coin_rate",
  {
    id: c.id("cnr"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    currency: c.string("currency").notNull(),
    valuePerCoin: c.decimal("value_per_coin", 4).notNull(),
  },
  (d) => [
    index("coin_rate_currency_created_idx").on(d.currency, d.createdAt),
  ],
);

export const eventPayoutDef = defineTable(
  "event_payout",
  {
    id: c.id("evp"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    eventType: c.string("event_type", 64).$type<"booking_paid" | "first_booking" | "birthday_booking" | "manual_adjustment" | "wallet_credited" | "ticket_created" | "ticket_reply" | "ticket_resolved" | "friend_request" | "friend_accepted" | "staff_invitation">().notNull(),
    enabled: c.bool("enabled").notNull().default(false),
    coins: c.int("coins").notNull().default(0),
  },
  (d) => [
    check("event_payout_event_type_enum", (t) => oneOf(t.eventType, ["booking_paid","first_booking","birthday_booking","manual_adjustment","wallet_credited","ticket_created","ticket_reply","ticket_resolved","friend_request","friend_accepted","staff_invitation"])),
    unique("event_payout_event_type_unique").on(d.eventType),
  ],
);

export const walletLedgerDef = defineTable(
  "wallet_ledger",
  {
    id: c.id("wlt"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    direction: c.string("direction", 64).$type<"debit" | "credit">().notNull(),
    eventType: c.string("event_type", 64).$type<"booking_paid" | "first_booking" | "birthday_booking" | "manual_adjustment" | "wallet_credited" | "ticket_created" | "ticket_reply" | "ticket_resolved" | "friend_request" | "friend_accepted" | "staff_invitation">(),
    sourceType: c.string("source_type").notNull(),
    sourceId: c.string("source_id").notNull(),
    coins: c.int("coins").notNull(),
    memo: c.text("memo"),
    orderId: c.ref("order_id").references(() => bookingsDef.columns.id),
    reservedUntil: c.time("reserved_until"),
  },
  (d) => [
    check("wallet_ledger_direction_enum", (t) => oneOf(t.direction, ["debit","credit"])),
    check("wallet_ledger_event_type_enum", (t) => oneOf(t.eventType, ["booking_paid","first_booking","birthday_booking","manual_adjustment","wallet_credited","ticket_created","ticket_reply","ticket_resolved","friend_request","friend_accepted","staff_invitation"])),
    index("wallet_user_created_idx").on(d.userId, d.createdAt),
    index("wallet_reserved_until_idx").on(d.reservedUntil),
    unique("wallet_earn_idempotent_idx").on(d.sourceType, d.sourceId, d.eventType),
    index("wallet_order_idx").on(d.orderId),
  ],
);
