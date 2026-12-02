"use server";

import { ValidationError } from "@foundry/commons";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action";
import { currentUserId } from "@/lib/services/session-service";
import { recordAudit } from "@/lib/identity/audit";
import { googleMerchant, merchantDeps, runMerchantSync } from "@/lib/google/merchant/config";
import { cleanDetails } from "@/lib/google/merchant/details";
import { saveDetails } from "@/lib/google/merchant/details-store";
import { merchantImageUrl } from "@/lib/google/merchant/images";
import { MERCHANT_SETTINGS_HREF } from "@/lib/google/merchant/plugin";
import { listedSizes } from "@/lib/google/merchant/products";
import { connectMerchant, disconnectMerchant, merchantClient } from "@/lib/google/merchant/sync";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { filesPublicBaseUrl } from "@/lib/runtime/env";
import { publicOrigin } from "@/lib/routing/apex";

const OPTS = { guard: { settings: ["write"] }, revalidate: [MERCHANT_SETTINGS_HREF, "/dashboard/settings/integrations"] } as const;

const audit = async (changes: Record<string, unknown>) =>
  recordAudit({ entity: "integrations", entityPublicId: "googleMerchant", operation: "update", changes, createdBy: await currentUserId() });

export async function connectMerchantAction(input: { accountId: string; developerEmail: string }): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const accountId = String(input.accountId);
    await connectMerchant(merchantDeps, { accountId, developerEmail: String(input.developerEmail) });
    await audit({ _action: "google_merchant_connected", accountId: accountId.trim() });
  });
}

export async function saveMerchantImage(mealKey: string, url: string | null): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    // Removing is always allowed: a size that is no longer listed can still have an image.
    if (url !== null) {
      const [catalog, trial] = await Promise.all([loadCatalogSnapshot(), getTrialSettings()]);
      if (!listedSizes(catalog, trial).some((s) => s.key === mealKey)) throw new ValidationError("That size is not on sale");
    }
    const { images } = await googleMerchant.get();
    const next = { ...images };
    if (url === null) delete next[mealKey];
    else next[mealKey] = merchantImageUrl(String(url), filesPublicBaseUrl());
    await googleMerchant.update({ images: next });
    await audit({ _action: url === null ? "google_merchant_image_removed" : "google_merchant_image_saved", mealKey });
  });
}

export async function syncMerchantNow(): Promise<ActionResult<{ pushed: number; removed: number }>> {
  return staffAction(OPTS, async () => {
    const cfg = await googleMerchant.get();
    if (!cfg.installed || !cfg.accountId) throw new ValidationError("Connect a Merchant Center account first");
    const result = await runMerchantSync();
    await audit({ _action: "google_merchant_sync", ...result });
    if (result.error) throw new ValidationError(result.error);
    return { pushed: result.pushed, removed: result.removed };
  });
}

export async function disconnectMerchantAction(): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const { accountId } = await googleMerchant.get();
    await disconnectMerchant(merchantDeps);
    await audit({ _action: "google_merchant_disconnected", accountId });
  });
}

/** Links the website to the account. Google refuses until the site is verified. */
export async function claimWebsiteAction(): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const { accountId } = await googleMerchant.get();
    if (!accountId) throw new ValidationError("Connect a Merchant Center account first");
    if (!merchantDeps.canPublish()) throw new ValidationError("Only the live site can claim the website.");
    await (await merchantClient(merchantDeps)).claimHomepage(accountId);
    await audit({ _action: "google_merchant_website_claimed", accountId });
  });
}

/** Saves the listing attributes an admin changed for one meal size; blank fields go back to the default. Applies at the next sync. */
export async function saveMerchantDetails(mealKey: string, input: Record<string, string>): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const [catalog, trial] = await Promise.all([loadCatalogSnapshot(), getTrialSettings()]);
    if (!listedSizes(catalog, trial).some((s) => s.key === mealKey)) throw new ValidationError("That size is not on sale");
    const details = cleanDetails(input, publicOrigin());
    if (!(await saveDetails(mealKey, details))) throw new ValidationError("That meal size no longer exists");
    await audit({ _action: "google_merchant_details_saved", mealKey, fields: Object.keys(details) });
  });
}
