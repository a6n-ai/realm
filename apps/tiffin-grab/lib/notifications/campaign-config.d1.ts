import { buildCampaignConfig } from "@relay/engine";
import type { Db } from "@/db/d1/client";
import { getBrandOrganizationAddress } from "@/lib/services/organizations.service.d1";
import { BRAND_NAME } from "@/lib/brand";
import { processEnv } from "@/lib/runtime/env";

/**
 * The CASL-required postal address is admin-editable (brand client's address), not an env var. Every caller goes
 * through here so preview, checks and send agree on whether a footer exists.
 */
export async function campaignConfig(db: Db) {
  const postalAddress = await getBrandOrganizationAddress(db);
  const env = postalAddress ? { ...processEnv(), CAMPAIGN_POSTAL_ADDRESS: postalAddress } : processEnv();
  // The package keeps a tables reference in the result; the D1 handlers do not read it.
  const cfg = buildCampaignConfig({} as never, env, { senderName: BRAND_NAME });
  if (!cfg) return undefined;
  const { tables: _unused, ...rest } = cfg;
  return rest;
}

/** Without sender/unsubscribe config the handler renders nothing, so a send must be refused up front. */
export const footerConfigured = async (db: Db) => !!(await campaignConfig(db));
