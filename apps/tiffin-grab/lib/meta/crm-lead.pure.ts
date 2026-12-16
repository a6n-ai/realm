import { normalizeMetaLeadId, type SendMetaEventArgs } from "@foundry/meta-pixel";
import { statusLabel, type SubStatus } from "@/lib/inquiries/status";

/** CRM product name Meta shows as lead_event_source. */
export const META_CRM_LEAD_EVENT_SOURCE = "TiffinGrab";

/** Ads Manager “qualified” optimization target — fired on convert (took_plan / took_trial). */
export const META_CRM_QUALIFIED_EVENT = "QualifiedLead";

export type MetaCrmInquiry = {
  publicId: string;
  metaLeadId: string | null;
  email: string | null;
  phone: string | null;
  fullName: string | null;
};

/** The CRM Conversions API stage event for an Instant Forms lead; null without a Meta lead_id (website leads stay on the website Pixel path). */
export function crmLeadEventArgs(input: {
  inquiry: MetaCrmInquiry;
  /** Stable per inquiry + stage so Meta dedupes retries. */
  eventId: string;
  eventName: string;
  eventTime?: number;
}): SendMetaEventArgs | null {
  const leadId = normalizeMetaLeadId(input.inquiry.metaLeadId);
  if (!leadId) return null;
  return {
    eventName: input.eventName,
    eventId: input.eventId,
    eventTime: input.eventTime ?? Math.floor(Date.now() / 1000),
    actionSource: "system_generated",
    userData: { leadId, email: input.inquiry.email, phone: input.inquiry.phone, fullName: input.inquiry.fullName, country: "ca" },
    customData: { event_source: "crm", lead_event_source: META_CRM_LEAD_EVENT_SOURCE },
  };
}

export const crmLeadCreatedArgs = (inquiry: MetaCrmInquiry, eventTime?: number) =>
  crmLeadEventArgs({ inquiry, eventName: "Lead", eventId: `crm:${inquiry.publicId}:Lead`, eventTime });

/** Staff pipeline status change → CRM stage event (not convert). */
export function crmLeadStatusArgs(inquiry: MetaCrmInquiry, subStatus: SubStatus | null) {
  const name = statusLabel(subStatus) || "New";
  // event_id must be stable and URL-safe; event_name keeps the human CRM label.
  return crmLeadEventArgs({ inquiry, eventName: name, eventId: `crm:${inquiry.publicId}:${name.replace(/\s+/g, "_")}` });
}

export const crmQualifiedLeadArgs = (inquiry: MetaCrmInquiry) =>
  crmLeadEventArgs({ inquiry, eventName: META_CRM_QUALIFIED_EVENT, eventId: `crm:${inquiry.publicId}:${META_CRM_QUALIFIED_EVENT}` });
