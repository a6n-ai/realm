import { UpdatableRepository } from "@foundry/database";
import { sql } from "drizzle-orm";
import { db, type Db } from "@/db/d1/client";
import { studioSessions } from "@/db/d1/schema";

export type StudioSessionRow = typeof studioSessions.$inferSelect;

export class StudioSessionsRepository extends UpdatableRepository<typeof studioSessions, Db, string> {
  /** Every class edit moves the version, so a booking priced from the old class cannot save. */
  override updateByPublicId(publicId: string, patch: Record<string, unknown>, actorId?: string | null) {
    return super.updateByPublicId(publicId, { ...patch, version: sql`${studioSessions.version} + 1` }, actorId);
  }
}

export const studioSessionsRepository = new StudioSessionsRepository(
  db,
  studioSessions,
  studioSessions.publicId,
  studioSessions.id,
);
