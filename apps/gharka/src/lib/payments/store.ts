import type { IntegrationsConfigStore } from "@foundry/commons/plugin";
import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";

/** One kitchen's integrations blob. @foundry/payments owns the "stripe" key and seals its secrets. */
export function integrationsStore(db: CrmDb, org: string, now: () => number = Date.now): IntegrationsConfigStore {
  return {
    async get() {
      const [r] = await db.all<{ data: string }>(sql`SELECT data FROM integrations_config WHERE organization_id = ${org}`);
      return r ? (JSON.parse(r.data) as Record<string, unknown>) : {};
    },
    async set(cfg) {
      const at = now();
      await db.run(sql`INSERT INTO integrations_config (id, created_at, updated_at, organization_id, data)
        VALUES (${newId("icf")}, ${at}, ${at}, ${org}, ${JSON.stringify(cfg)})
        ON CONFLICT (organization_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`);
    },
  };
}
