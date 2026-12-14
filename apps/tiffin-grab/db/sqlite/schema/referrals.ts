import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sqliteEnum } from "../enum";
import { REFERRAL_STATUSES } from "./enums";
import { updatableColumns } from "../columns";

import { users } from "./auth";
import { orders } from "./orders";

export const referralStatus = sqliteEnum("referral_status", REFERRAL_STATUSES);

// One row per referred friend. The wallet ledger is the money truth; this row is
// the referral's state and what each side got, for the Refer tab and admin list.
export const referrals = sqliteTable("referrals", {
  ...updatableColumns("ref"),
  referrerUserId: text("referrer_user_id").notNull().references(() => users.id),
  // Unique: a customer is referred at most once.
  referredUserId: text("referred_user_id").notNull().unique().references(() => users.id),
  status: referralStatus("status").notNull().default("joined"),
  // The friend's first paid order, set when it qualifies.
  qualifyingOrderId: text("qualifying_order_id").references(() => orders.id),
  referrerCoins: integer("referrer_coins").notNull().default(0),
  friendCoins: integer("friend_coins").notNull().default(0),
  // Why a side earned nothing: off | cap | wallet_cap | no_rate | referrer_inactive.
  skipReason: text("skip_reason"),
}, (t) => [index("referrals_referrer_idx").on(t.referrerUserId)]);
