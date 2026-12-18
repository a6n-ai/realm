import { c, check, defineTable, index, unique, oneOf, type AnyCol } from "@foundry/database/factory";
import { sql } from "drizzle-orm";

import { organizationDef } from "./organizations";



export const PROMO_PLACEMENTS = ["sticker", "popup", "section", "bar"] as const;

export const promotionsDef = defineTable(
  "promotions",
  {
    ...c.updatable("prm"),
    publicId: c.alias("public_id", "id"),
    organizationId: c.text("organization_id").references(() => organizationDef.columns.id),
    title: c.text("title").notNull(),
    blurb: c.text("blurb"),
    badge: c.text("badge"),
    body: c.text("body"),
    html: c.text("html"),
    imageUrl: c.text("image_url"),
    couponCode: c.text("coupon_code"),
    ctaLabel: c.text("cta_label").notNull().default("Claim offer"),
    ctaHref: c.text("cta_href"),
    placements: c.json<string[]>("placements").notNull().default([]),
    startsAt: c.time("starts_at"),
    endsAt: c.time("ends_at"),
    active: c.bool("active").notNull().default(true),
    priority: c.int("priority").notNull().default(0),
    site: c.text("site").notNull().default("tiffingrab"),
  },
  (t) => [
    index("promotions_active_idx").on(t.active, t.priority),
  ],
);
