import { recordAudit } from "@/lib/identity/audit";
import { currentUserId } from "@/lib/services/session-service";

/** One audit entry for a change to the Merchant Center settings, whoever made it (the page or the API). */
export async function auditMerchant(changes: Record<string, unknown>): Promise<void> {
  await recordAudit({ entity: "integrations", entityPublicId: "googleMerchant", operation: "update", changes, createdBy: await currentUserId() });
}
