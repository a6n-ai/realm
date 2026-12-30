import { c, check, defineTable, index, oneOf, unique } from "@foundry/database/factory";
import { currentAppId } from "./current-app-id";
import { usersDef } from "./auth";
import { bookingsDef } from "./studio";
import type { PaymentLifecycle } from "@foundry/payments";

export const PAYMENT_STATUSES = [
  "awaiting_payment",
  "pending_verification",
  "paid",
  "rejected",
  "refunded",
] as const satisfies readonly PaymentLifecycle[];
export const LEDGER_DIRECTIONS = ["debit", "credit"] as const;
export const LEDGER_ENTRY_TYPES = ["payment", "refund", "discount", "adjustment"] as const;
export const paymentStatus = { enumValues: [...PAYMENT_STATUSES] } as const;
export const ledgerDirection = { enumValues: [...LEDGER_DIRECTIONS] } as const;
export const ledgerEntryType = { enumValues: [...LEDGER_ENTRY_TYPES] } as const;
/**
 * One payment for a booking (the payable). `method` is the Foundry provider id
 * (etransfer / cash / manual today; Stripe later without an enum rewrite).
 */

export const ledgerEntriesDef = defineTable(
  "ledger_entries",
  {
    id: c.id("led"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    bookingId: c.ref("booking_id").references(() => bookingsDef.columns.id),
    paymentId: c.ref("payment_id").references(() => paymentsDef.columns.id),
    direction: c.string("direction", 64).$type<"debit" | "credit">().notNull(),
    type: c.string("type", 64).$type<"payment" | "refund" | "discount" | "adjustment">().notNull(),
    amount: c.decimal("amount", 2).notNull(),
    currency: c.text("currency").notNull(),
    memo: c.text("memo"),
    providerEventId: c.string("provider_event_id"),
  },
  (d) => [
    check("ledger_entries_direction_enum", (t) => oneOf(t.direction, ["debit","credit"])),
    check("ledger_entries_type_enum", (t) => oneOf(t.type, ["payment","refund","discount","adjustment"])),
    index("ledger_user_created_idx").on(d.userId, d.createdAt),
    index("ledger_booking_idx").on(d.bookingId),
    unique("ledger_provider_event_idx").on(d.providerEventId),
  ],
);

export const paymentsDef = defineTable(
  "payments",
  {
    id: c.id("pay"),
    publicId: c.alias("public_id", "id"),
    appId: c.ref("app_id").notNull().$defaultFn(currentAppId),
    createdAt: c.time("created_at").notNull().$defaultFn(() => Date.now()),
    createdBy: c.ref("created_by"),
    updatedAt: c.time("updated_at").notNull().$defaultFn(() => Date.now()).$onUpdateFn(() => Date.now()),
    updatedBy: c.ref("updated_by"),
    bookingId: c.ref("booking_id").notNull().references(() => bookingsDef.columns.id),
    userId: c.ref("user_id").notNull().references(() => usersDef.columns.id),
    status: c.string("status", 64).$type<"awaiting_payment" | "pending_verification" | "paid" | "rejected" | "refunded">().notNull().default("awaiting_payment"),
    method: c.text("method").notNull(),
    amount: c.decimal("amount", 2).notNull(),
    currency: c.text("currency").notNull(),
    reference: c.text("reference"),
    providerEventId: c.string("provider_event_id"),
    claimedAt: c.time("claimed_at"),
    capturedAt: c.time("captured_at"),
    note: c.text("note"),
  },
  (d) => [
    check("payments_status_enum", (t) => oneOf(t.status, ["awaiting_payment","pending_verification","paid","rejected","refunded"])),
    index("payments_booking_idx").on(d.bookingId),
    index("payments_user_idx").on(d.userId),
    unique("payments_provider_event_idx").on(d.providerEventId),
  ],
);
