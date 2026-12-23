import { atomic, newId } from "@foundry/database";
import { eq, sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import { organizations } from "../../db/schema";
import type { Actor } from "../auth/actor";
import { type Details, detailsSchema } from "./schemas";

const changed = (res: unknown): number => (res as { meta?: { changes?: number } })?.meta?.changes ?? 0;

// Stored metadata may be anything: only the strings we know are read.
function parseMetadata(raw: string | null | undefined): Record<string, unknown> {
  try {
    return (JSON.parse(raw ?? "") as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
}

export async function readDetails(db: CrmDb, organizationId: string): Promise<Details> {
  const [org] = await db
    .select({ name: organizations.name, metadata: organizations.metadata })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  const meta = parseMetadata(org?.metadata);
  const text = (key: string) => {
    const value = meta[key];
    return typeof value === "string" ? value : "";
  };
  return { name: org?.name ?? "", phone: text("phone"), email: text("email"), address: text("address"), city: text("city") };
}

// The organisation comes from the actor: nobody edits an organisation they are not working in.
export async function saveDetails(db: CrmDb, actor: Actor, input: Details): Promise<{ ok: true } | { ok: false; code: "invalid" | "not_found" }> {
  const parsed = detailsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid" };
  const { name, ...contact } = parsed.data;
  const [upd] = await atomic(db, () => [
    sql`UPDATE organizations SET name = ${name},
      metadata = json_patch(CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END, ${JSON.stringify(contact)})
      WHERE id = ${actor.organizationId}`,
    {
      onlyIfPreviousChanged: 1,
      query: sql`INSERT INTO audit_log (id, created_at, created_by, organization_id, action, actor_id, target, data)
        SELECT ${newId("aud")}, ${Date.now()}, ${actor.userId}, ${actor.organizationId}, 'organization.rename', ${actor.userId},
          ${actor.organizationId}, ${JSON.stringify(parsed.data)}`,
    },
  ]);
  return changed(upd) === 1 ? { ok: true } : { ok: false, code: "not_found" };
}
