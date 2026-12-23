import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";
import { REFERRAL_STATUSES } from "../../schema/enums";
import { usersDef } from "./auth";
import { ordersDef } from "./orders";



export const referralsDef = defineTable(
  "referrals",
  {
    ...c.updatable("ref"),
    publicId: c.alias("public_id", "id"),
    referrerUserId: c.ref("referrer_user_id").notNull().references(() => usersDef.columns.id),
    referredUserId: c.ref("referred_user_id").notNull().references(() => usersDef.columns.id),
    status: c.string("status", 64).$type<(typeof referralStatus.enumValues)[number]>().notNull().default("joined"),
    qualifyingOrderId: c.ref("qualifying_order_id").references(() => ordersDef.columns.id),
    referrerCoins: c.int("referrer_coins").notNull().default(0),
    friendCoins: c.int("friend_coins").notNull().default(0),
    skipReason: c.text("skip_reason"),
  },
  (t) => [
    index("referrals_referrer_idx").on(t.referrerUserId),
    check("referrals_status_enum", (t) => oneOf(t.status, referralStatus.enumValues)),
    unique("referrals_referredUserId_uq").on(t.referredUserId),
  ],
);

export const referralStatus = { enumValues: REFERRAL_STATUSES };
