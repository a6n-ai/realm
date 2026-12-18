import { recordAudit } from "@/lib/wire/site-audit.d1";
import { currentUserId } from "@/lib/services/session-user.d1";

export async function auditMerchant(changes: Record<string, unknown>): Promise<void> {
  await recordAudit({ entity: "integrations", entityPublicId: "googleMerchant", operation: "update", changes, createdBy: await currentUserId() });
}
