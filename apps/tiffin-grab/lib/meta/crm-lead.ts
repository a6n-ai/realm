import type { SendMetaEventArgs } from "@foundry/meta-pixel";
import type { SubStatus } from "@/lib/inquiries/status";
import { sendMetaEvent } from "./capi.d1";
import { crmLeadCreatedArgs, crmLeadEventArgs, crmLeadStatusArgs, crmQualifiedLeadArgs, type MetaCrmInquiry } from "./crm-lead.pure";

export { META_CRM_LEAD_EVENT_SOURCE, META_CRM_QUALIFIED_EVENT, type MetaCrmInquiry } from "./crm-lead.pure";

const fire = (args: SendMetaEventArgs | null) => { if (args) sendMetaEvent(args, "tiffingrab"); };

/**
 * Fire a CRM Conversions API stage event for Instant Forms leads.
 * No-ops without a Meta lead_id (website leads stay on the website Pixel path).
 */
export function sendMetaCrmLeadEvent(input: Parameters<typeof crmLeadEventArgs>[0]): void {
  fire(crmLeadEventArgs(input));
}

export const sendMetaCrmLeadCreated = (inquiry: MetaCrmInquiry, eventTime?: number): void => fire(crmLeadCreatedArgs(inquiry, eventTime));

export const sendMetaCrmLeadStatus = (inquiry: MetaCrmInquiry, subStatus: SubStatus | null): void => fire(crmLeadStatusArgs(inquiry, subStatus));

export const sendMetaCrmQualifiedLead = (inquiry: MetaCrmInquiry): void => fire(crmQualifiedLeadArgs(inquiry));
