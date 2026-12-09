import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { pickAssignee, type PoolMember, type Strategy } from "./assign";
import type { SaveRuleInput } from "./schemas";

export type Rule = { scope: string; strategy: Strategy; members: PoolMember[] };
export type Staff = { id: string; name: string };
type Row = { scope: string; strategy: Strategy; members: string; cursor: string | null };

export function createOwnerService(db: CrmDb, org: string, now: () => number = Date.now, random: () => number = Math.random) {
  /** Who may own work: members who can sign in, so not someone still to accept their invite. */
  const staff = () =>
    db.all<Staff>(sql`SELECT u.id, u.name FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ${org} AND u.status = 'active' AND u.password_set = 1 ORDER BY u.name COLLATE NOCASE`);

  return {
    staff,

    async rules(): Promise<Rule[]> {
      const rows = await db.all<Row>(sql`SELECT scope, strategy, members, cursor FROM owner_rules WHERE organization_id = ${org} ORDER BY scope`);
      return rows.map((r) => ({ scope: r.scope, strategy: r.strategy, members: JSON.parse(r.members) as PoolMember[] }));
    },

    async save(input: SaveRuleInput, actor: Actor): Promise<{ ok: true } | { ok: false; code: "invalid" }> {
      const known = new Set((await staff()).map((s) => s.id));
      if (input.members.some((m) => !known.has(m.userId))) return { ok: false, code: "invalid" };
      const at = now();
      await db.run(sql`INSERT INTO owner_rules (id, created_at, created_by, updated_at, updated_by, organization_id, scope, strategy, members)
        VALUES (${newId("own")}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${input.scope}, ${input.strategy}, ${JSON.stringify(input.members)})
        ON CONFLICT (organization_id, scope) DO UPDATE SET strategy = excluded.strategy, members = excluded.members,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by`);
      return { ok: true };
    },

    async remove(scope: string): Promise<{ ok: true } | { ok: false; code: "not_found" }> {
      const r = await db.run(sql`DELETE FROM owner_rules WHERE organization_id = ${org} AND scope = ${scope}`);
      return r.meta.changes ? { ok: true } : { ok: false, code: "not_found" };
    },

    /**
     * The owner for a new record. A source's own rule wins over the general inquiry rule; with no rule,
     * or nobody left in its pool, the creator keeps it.
     * shortcut: two records made at the same instant can take the same turn; fine at a kitchen's volume.
     */
    async assign(entity: "inquiry" | "order", actor: Actor, source?: string | null): Promise<string> {
      const scoped = source && entity === "inquiry" ? `inquiry:${source}` : entity;
      const [rule] = await db.all<Row>(sql`SELECT scope, strategy, members, cursor FROM owner_rules
        WHERE organization_id = ${org} AND scope IN (${scoped}, ${entity}) ORDER BY length(scope) DESC LIMIT 1`);
      if (!rule) return actor.userId;
      const active = new Set((await staff()).map((s) => s.id));
      const pool = (JSON.parse(rule.members) as PoolMember[]).filter((m) => active.has(m.userId));
      const picked = pickAssignee(rule.strategy, pool, rule.cursor, random());
      if (!picked) return actor.userId;
      if (rule.strategy === "round_robin") await db.run(sql`UPDATE owner_rules SET cursor = ${picked} WHERE organization_id = ${org} AND scope = ${rule.scope}`);
      return picked;
    },
  };
}
