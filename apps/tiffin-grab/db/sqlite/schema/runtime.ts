import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";


// Workers isolates share no process memory, so this state lives in Postgres.

const nextIdText = sql`(next_id())::text`;

/** Short leases (pay lock, OptimoRoute poll lock) plus small values (OptimoRoute cursor). */
export const runtimeLeases = sqliteTable("runtime_leases", {
  key: text("key").primaryKey(),
  holder: text("holder"),
  expiresAt: integer("expires_at"),
  value: text("value"),
  updatedAt: integer("updated_at").notNull(),
});

/** Hourly OTP send caps per recipient / IP. */
export const otpThrottle = sqliteTable("otp_throttle", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: integer("window_start").notNull(),
});

/** Better Auth `rateLimit` model (storage: "database"). Shape fixed by better-auth core. */
export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey().default(nextIdText),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});
