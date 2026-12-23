import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { DEFAULT_SOURCES, type LeadSource, type SaveSourceInput } from "./schemas";

export type SourceResult = { ok: true; key: string } | { ok: false; code: "duplicate" | "not_found" };

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);

export function createLeadSourceService(db: CrmDb, org: string, now: () => number = Date.now) {
  const stored = () =>
    db.all<{ key: string; name: string; active: number }>(sql`SELECT key, name, active FROM lead_sources WHERE organization_id = ${org} ORDER BY sort, name`);

  async function list(): Promise<LeadSource[]> {
    const rows = await stored();
    if (!rows.length) return DEFAULT_SOURCES.map((s) => ({ ...s, active: true }));
    return rows.map((r) => ({ key: r.key, name: r.name, active: r.active === 1 }));
  }

  const insert = (key: string, name: string, active: boolean, sort: number, actor: Actor) =>
    sql`INSERT INTO lead_sources (id, created_at, created_by, updated_at, updated_by, organization_id, key, name, active, sort)
      VALUES (${newId("lds")}, ${now()}, ${actor.userId}, ${now()}, ${actor.userId}, ${org}, ${key}, ${name}, ${active ? 1 : 0}, ${sort})`;

  return {
    list,

    /** Whether a record may take this source: it is active, or the record already had it. */
    async accepts(key: string | undefined, current?: string | null): Promise<boolean> {
      if (!key || key === current) return true;
      return (await list()).some((s) => s.key === key && s.active);
    },

    /** The first edit writes the built-in six, so they can be renamed or switched off like any other. */
    async save(input: SaveSourceInput, actor: Actor): Promise<SourceResult> {
      const current = await list();
      // A name with no Latin letters or digits, say in Arabic, gets a made-up key.
      const key = input.key ?? (slug(input.name) || `src-${crypto.randomUUID().slice(0, 8)}`);
      if (input.key && !current.some((s) => s.key === key)) return { ok: false, code: "not_found" };
      if (!input.key && current.some((s) => s.key === key)) return { ok: false, code: "duplicate" };
      if (current.some((s) => s.key !== key && s.name.toLowerCase() === input.name.toLowerCase())) return { ok: false, code: "duplicate" };
      const seed = (await stored()).length ? [] : DEFAULT_SOURCES.map((s, i) => insert(s.key, s.name, true, i, actor));
      const write = input.key
        ? sql`UPDATE lead_sources SET name = ${input.name}, active = ${input.active ? 1 : 0}, updated_at = ${now()}, updated_by = ${actor.userId}
            WHERE organization_id = ${org} AND key = ${key}`
        : insert(key, input.name, input.active, current.length, actor);
      await atomic(db, () => [...seed, write]);
      return { ok: true, key };
    },
  };
}
