import { recordAudit } from "@/lib/identity/audit";

/** Who blocked or unblocked an address. A log only: the block itself lives in message_suppression and Relay. */
export const auditEmailBlock = (address: string, operation: "create" | "delete", by: "staff" | "customer", createdBy: bigint | null = null) =>
  recordAudit({ entity: "email_block", entityPublicId: address.trim().toLowerCase(), operation, changes: { by }, createdBy });
