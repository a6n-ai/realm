import { buildCampaignConfig } from "@relay/engine";
import { getBrandOrganizationAddress } from "@/lib/services/organizations.service";
import { BRAND_NAME } from "@/lib/brand";
import { processEnv } from "@/lib/runtime/env";
import { notificationTables } from "./tables";

/**
 * The CASL-required postal address is admin-editable (brand client's address), not an env var. Every caller goes
 * through here so preview, checks and send agree on whether a footer exists.
 */
export async function campaignConfig() {
  const postalAddress = await getBrandOrganizationAddress();
  const env = postalAddress ? { ...processEnv(), CAMPAIGN_POSTAL_ADDRESS: postalAddress } : processEnv();
  return buildCampaignConfig(notificationTables, env, { senderName: BRAND_NAME });
}

/** Without sender/unsubscribe config the handler renders nothing, so a send must be refused up front. */
export const footerConfigured = async () => !!(await campaignConfig());
