import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { pickLive } from "./live";
import { PROMO_PLACEMENTS, type PromoPlacement, type savePromotionSchema } from "./schemas";
import type { z } from "zod";

export interface PromotionRow {
  id: string;
  title: string;
  blurb: string | null;
  badge: string | null;
  imageUrl: string | null;
  code: string | null;
  ctaLabel: string;
  ctaHref: string | null;
  placements: PromoPlacement[];
  startsOn: string | null;
  endsOn: string | null;
  active: boolean;
  priority: number;
  updatedAt: number;
}

type Raw = {
  id: string; title: string; blurb: string | null; badge: string | null; image_url: string | null; code: string | null; cta_label: string; cta_href: string | null;
  placements: string; starts_on: string | null; ends_on: string | null; active: number; priority: number; updated_at: number;
};

const isPlacement = (s: string): s is PromoPlacement => (PROMO_PLACEMENTS as readonly string[]).includes(s);
const row = (r: Raw): PromotionRow => ({
  id: r.id, title: r.title, blurb: r.blurb, badge: r.badge, imageUrl: r.image_url, code: r.code, ctaLabel: r.cta_label, ctaHref: r.cta_href,
  placements: r.placements.split(",").filter(isPlacement), startsOn: r.starts_on, endsOn: r.ends_on, active: r.active === 1, priority: r.priority, updatedAt: r.updated_at,
});
const COLS = sql`id, title, blurb, badge, image_url, code, cta_label, cta_href, placements, starts_on, ends_on, active, priority, updated_at`;

export type PromotionResult = { ok: true; id: string } | { ok: false; code: "not_found" };

export function createPromotionService(db: CrmDb, org: string, now: () => number = Date.now) {
  return {
    async list(): Promise<PromotionRow[]> {
      const rows = await db.all<Raw>(sql`SELECT ${COLS} FROM promotions WHERE organization_id = ${org} ORDER BY active DESC, priority DESC, updated_at DESC`);
      return rows.map(row);
    },

    /** What the public site shows on `today` (YYYY-MM-DD, business timezone), highest priority first. */
    async live(today: string): Promise<PromotionRow[]> {
      const rows = await db.all<Raw>(sql`SELECT ${COLS} FROM promotions WHERE organization_id = ${org} AND active = 1
        AND (starts_on IS NULL OR starts_on <= ${today}) AND (ends_on IS NULL OR ends_on >= ${today})`);
      return pickLive(rows.map(row), today);
    },

    // Never hard-deleted: switching one off keeps its history, as on TiffinGrab.
    async setActive(id: string, active: boolean, actor: Actor): Promise<PromotionResult> {
      const r = await db.run(sql`UPDATE promotions SET active = ${active ? 1 : 0}, updated_at = ${now()}, updated_by = ${actor.userId} WHERE id = ${id} AND organization_id = ${org}`);
      return r.meta.changes ? { ok: true, id } : { ok: false, code: "not_found" };
    },

    async save(input: z.output<typeof savePromotionSchema>, actor: Actor): Promise<PromotionResult> {
      const at = now();
      const v = {
        ...input,
        placements: input.placements.join(","),
        startsOn: input.startsOn ?? null,
        endsOn: input.endsOn ?? null,
        active: input.active ? 1 : 0,
      };
      if (input.id) {
        const r = await db.run(sql`UPDATE promotions SET title = ${v.title}, blurb = ${v.blurb}, badge = ${v.badge}, image_url = ${v.imageUrl}, code = ${v.code},
          cta_label = ${v.ctaLabel}, cta_href = ${v.ctaHref}, placements = ${v.placements}, starts_on = ${v.startsOn}, ends_on = ${v.endsOn},
          active = ${v.active}, priority = ${v.priority}, updated_at = ${at}, updated_by = ${actor.userId}
          WHERE id = ${input.id} AND organization_id = ${org}`);
        return r.meta.changes ? { ok: true, id: input.id } : { ok: false, code: "not_found" };
      }
      const id = newId("prm");
      await db.run(sql`INSERT INTO promotions (id, created_at, created_by, updated_at, updated_by, organization_id, title, blurb, badge, image_url, code, cta_label, cta_href, placements, starts_on, ends_on, active, priority)
        VALUES (${id}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${v.title}, ${v.blurb}, ${v.badge}, ${v.imageUrl}, ${v.code}, ${v.ctaLabel}, ${v.ctaHref}, ${v.placements}, ${v.startsOn}, ${v.endsOn}, ${v.active}, ${v.priority})`);
      return { ok: true, id };
    },
  };
}
