import { recordAudit } from "@/lib/wire/site-audit.d1";

/** Who blocked or unblocked an address. A log only: the block itself lives in message_suppression and Relay. */
export const auditEmailBlock = (address: string, operation: "create" | "delete", by: "staff" | "customer", createdBy: string | null = null) =>
  recordAudit({ entity: "email_block", entityPublicId: address.trim().toLowerCase(), operation, changes: { by }, createdBy });
