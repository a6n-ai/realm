import { recordAudit } from "@/lib/identity/audit";
import { currentUserId } from "@/lib/services/session-service";

export async function auditMerchant(changes: Record<string, unknown>): Promise<void> {
  await recordAudit({ entity: "integrations", entityPublicId: "googleMerchant", operation: "update", changes, createdBy: await currentUserId() });
}
