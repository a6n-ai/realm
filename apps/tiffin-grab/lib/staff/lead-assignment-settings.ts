import type { LeadAssignmentConfig } from "./assignment";
import { readAssignment } from "./lead-assignment.pure";
import { settingsCache, saveSetting } from "@/lib/settings";
import { db } from "@/db/client";
import { app } from "@/db/schema";

export async function getLeadAssignment(): Promise<LeadAssignmentConfig> {
  return settingsCache.getOrSet("assignment", async () => {
    const [row] = await db.select({ la: app.leadAssignment }).from(app).limit(1);
    return readAssignment(row?.la);
  });
}

export async function setLeadAssignment(cfg: LeadAssignmentConfig): Promise<void> {
  await saveSetting({ leadAssignment: cfg });
}
