import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";





export const runtimeLeasesDef = defineTable(
  "runtime_leases",
  {
    id: c.id("run"),
    key: c.string("key", 255).notNull(),
    holder: c.text("holder"),
    expiresAt: c.time("expires_at"),
    value: c.text("value"),
    updatedAt: c.time("updated_at").notNull(),
  },
  (t) => [
    unique("runtime_leases_key_pk").on(t.key),
  ],
);

export const otpThrottleDef = defineTable(
  "otp_throttle",
  {
    id: c.id("otp"),
    key: c.string("key", 255).notNull(),
    count: c.int("count").notNull(),
    windowStart: c.time("window_start").notNull(),
  },
  (t) => [
    unique("otp_throttle_key_pk").on(t.key),
  ],
);

export const rateLimitDef = defineTable(
  "rate_limit",
  {
    id: c.id("rat"),
    key: c.string("key", 255).notNull(),
    count: c.int("count").notNull(),
    lastRequest: c.time("last_request").notNull(),
  },
  (t) => [
    unique("rate_limit_key_uq").on(t.key),
  ],
);

/** One row per finished step of a settled payment's follow-on work, so a crashed settle resumes where it stopped. */
export const paymentEffectsDef = defineTable(
  "payment_effects",
  {
    id: c.id("pfx"),
    paymentId: c.ref("payment_id").notNull(),
    step: c.string("step", 64).notNull(),
    doneAt: c.time("done_at").notNull(),
  },
  (t) => [
    unique("payment_effects_payment_step_idx").on(t.paymentId, t.step),
  ],
);
