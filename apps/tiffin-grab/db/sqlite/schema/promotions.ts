import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { updatableColumns } from "../columns";

import { organization } from "./organizations";

export const PROMO_PLACEMENTS = ["sticker", "popup", "section", "bar"] as const;

// Marketing promotion shown on the public landing page. `body` is the editor source (HTML or
// React); `html` is the sanitized render the public page uses.
export const promotions = sqliteTable("promotions", {
  ...updatableColumns("prm"),
  organizationId: text("organization_id").references(() => organization.id),
  title: text("title").notNull(),
  blurb: text("blurb"),
  // Staff headline ("$65 off") for the hero sticker and card; null falls back to the coupon value.
  badge: text("badge"),
  body: text("body"),
  html: text("html"),
  imageUrl: text("image_url"),
  couponCode: text("coupon_code"),
  ctaLabel: text("cta_label").notNull().default("Claim offer"),
  ctaHref: text("cta_href"),
  placements: text("placements", { mode: "json" }).$type<string[]>().notNull().default([]),
  startsAt: integer("starts_at"),
  endsAt: integer("ends_at"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  priority: integer("priority").notNull().default(0),
  // Which public site shows the promotion: a Brand key (lib/brand.ts).
  site: text("site").notNull().default("tiffingrab"),
}, (t) => [
  index("promotions_active_idx").on(t.active, t.priority),
]);
