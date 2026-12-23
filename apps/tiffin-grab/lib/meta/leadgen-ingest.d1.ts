import { createLogger } from "@foundry/commons/logger";
import {
  fetchMetaLead,
  normalizeMetaLeadId,
  parseLeadgenWebhook,
  verifyLeadgenSignature,
} from "@foundry/meta-pixel";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { inquiriesService } from "@/lib/wire/inquiries.d1";
import { parsePhone } from "@/lib/services/contact";
import { getDefaultCountrySettingD1 } from "@/lib/settings/settings.d1";
import { metaPixel } from "@/lib/services/meta-pixel/config.d1";
import { sendMetaEventD1 } from "./capi.d1";
import { crmLeadCreatedArgs } from "./crm-lead.pure";

import { INSTANT_FORMS_LABEL, INSTANT_FORMS_SOURCE, INSTANT_FORMS_SUBSOURCE, POSTAL_FIELDS, formNotes, pickField } from "./leadgen-ingest.pure";

/** Fires the CRM Lead event for an inquiry that already exists (Meta redelivered the webhook). */
const sendMetaCrmLeadCreatedD1 = (inquiry: Parameters<typeof crmLeadCreatedArgs>[0], eventTime?: number): void => {
  const args = crmLeadCreatedArgs(inquiry, eventTime);
  if (args) sendMetaEventD1(args, "tiffingrab");
};
const log = createLogger("meta-leadgen-ingest");

/** Foundry's leadgenConnection ignores `installed`, so an uninstalled Meta plugin would still ingest and call Graph. */
export async function leadgenConnection() {
  return (await metaPixel.getConfig()).installed ? metaPixel.leadgenConnection() : null;
}

/**
 * Meta leadgen webhook POST. Always safe to retry (unique meta_lead_id + event_id).
 */
export async function ingestMetaLeadgenWebhook(
  rawBody: string,
  signatureHeader: string | null,
): Promise<{ ok: true; ingested: number } | { ok: false; error: string; status: 400 | 401 | 503 }> {
  const conn = await leadgenConnection();
  if (!conn) {
    return { ok: false, error: "Lead Ads ingest is not configured", status: 503 };
  }
  // Fail closed: the signature is the only proof a post came from Meta. 503 so Meta redelivers once the secret is saved.
  if (!conn.appSecret) {
    log.error("meta leadgen post refused: no readable app secret saved");
    return { ok: false, error: "Lead Ads app secret is not set", status: 503 };
  }
  if (!verifyLeadgenSignature(rawBody, signatureHeader, conn.appSecret)) {
    return { ok: false, error: "Invalid signature", status: 401 };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody) as unknown;
  } catch {
    return { ok: false, error: "Invalid JSON", status: 400 };
  }

  const entries = parseLeadgenWebhook(parsed);
  let ingested = 0;
  for (const entry of entries) {
    const ok = await ingestOneLeadgen(entry.leadgenId, conn.pageAccessToken, entry.createdTime);
    if (ok) ingested += 1;
  }
  return { ok: true, ingested };
}

async function ingestOneLeadgen(
  leadgenId: string,
  pageAccessToken: string,
  createdTime?: number,
): Promise<boolean> {
  const leadId = normalizeMetaLeadId(leadgenId);
  if (!leadId) return false;

  const existing = await findByMetaLeadId(leadId);
  if (existing) {
    sendMetaCrmLeadCreatedD1(
      {
        publicId: existing.publicId,
        metaLeadId: existing.metaLeadId,
        email: existing.email,
        phone: existing.phone,
        fullName: existing.fullName,
      },
      createdTime,
    );
    return true;
  }

  const lead = await fetchMetaLead(leadId, pageAccessToken);
  if (!lead) {
    log.warn({ leadId }, "meta leadgen fetch returned null");
    return false;
  }

  const email = lead.email?.trim() || null;
  const rawPhone = lead.phone?.trim() || null;
  const phone = await usablePhone(rawPhone);
  // Email-only forms have no name or phone. A name is required to open the inquiry.
  let fullName = lead.fullName?.trim() || null;
  if (!fullName && !phone && email) fullName = email.split("@")[0] || null;
  if (!phone && !fullName && !email) {
    log.warn({ leadId }, "meta leadgen lead has no contact fields");
    return false;
  }

  try {
    await ensureInstantFormsSubsource();
    // subStatus omitted: null is New (stage "new"). createOrFold fires CRM Lead when metaLeadId is new.
    await inquiriesService.createOrFold({
      fullName: fullName ?? undefined,
      phone: phone ?? undefined,
      email: email ?? undefined,
      postalCode: pickField(lead.fieldData, POSTAL_FIELDS),
      sourceKey: INSTANT_FORMS_SOURCE,
      subSourceKey: INSTANT_FORMS_SUBSOURCE,
      metaLeadId: leadId,
      notes: formNotes(lead.fieldData, phone ? undefined : rawPhone ?? undefined),
    });
    return true;
  } catch (err) {
    log.error({ err, leadId }, "meta leadgen inquiry create failed");
    return false;
  }
}

/** Catalog row so the inquiry can store Instant Forms even on a DB seeded before this subsource existed. */
async function ensureInstantFormsSubsource(): Promise<void> {
  const [existing] = await db
    .select({ id: s.leadSubsources.id })
    .from(s.leadSubsources)
    .where(eq(s.leadSubsources.key, INSTANT_FORMS_SUBSOURCE))
    .limit(1);
  if (existing) return;

  const [src] = await db
    .select({ id: s.leadSources.id })
    .from(s.leadSources)
    .where(eq(s.leadSources.key, INSTANT_FORMS_SOURCE))
    .limit(1);
  if (!src) {
    log.warn("facebook lead source missing; Instant Forms subsource not created");
    return;
  }
  await db.insert(s.leadSubsources).values({
    sourceId: src.id,
    key: INSTANT_FORMS_SUBSOURCE,
    label: INSTANT_FORMS_LABEL,
  });
}

async function usablePhone(raw: string | null): Promise<string | null> {
  if (!raw) return null;
  try {
    return parsePhone(raw, (await getDefaultCountrySettingD1(db)) ?? "CA");
  } catch {
    return null;
  }
}

async function findByMetaLeadId(leadId: string) {
  const [row] = await db
    .select({
      publicId: s.inquiries.id,
      metaLeadId: s.inquiries.metaLeadId,
      email: s.inquiries.email,
      phone: s.inquiries.phone,
      fullName: s.inquiries.fullName,
    })
    .from(s.inquiries)
    .where(eq(s.inquiries.metaLeadId, leadId))
    .limit(1);
  return row ?? null;
}
