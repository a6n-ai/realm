"use server";

import { ValidationError } from "@foundry/commons";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { googleMerchant, merchantDeps, runMerchantSync } from "@/lib/google/merchant/config";
import { auditMerchant } from "@/lib/google/merchant/audit";
import { cleanDetails } from "@/lib/google/merchant/details";
import { saveDetails } from "@/lib/google/merchant/details-store";
import { imageDeps } from "@/lib/google/merchant/image-deps";
import { setSizeImage } from "@/lib/google/merchant/image-save";
import { currentReturnPolicies, currentShipping, syncStore } from "@/lib/google/merchant/store-push";
import { loadStore } from "@/lib/google/merchant/store-config";
import { mergeSection, SECTION_KEYS, type StoreArea } from "@/lib/google/merchant/store-settings";
import { MERCHANT_SETTINGS_HREF } from "@/lib/google/merchant/plugin";
import { listedSizes } from "@/lib/google/merchant/products";
import { clearSyncLog, connectMerchant, disconnectMerchant, merchantClient } from "@/lib/google/merchant/sync";
import { loadCatalogSnapshot } from "@/lib/wire/public-site.d1";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { filesPublicBaseUrl } from "@/lib/runtime/env";
import { publicOrigin } from "@/lib/routing/apex";

const OPTS = { guard: { settings: ["write"] }, revalidate: [MERCHANT_SETTINGS_HREF, "/dashboard/settings/integrations"] } as const;

const audit = auditMerchant;

export async function connectMerchantAction(input: { accountId: string; developerEmail: string }): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const accountId = String(input.accountId);
    await connectMerchant(merchantDeps, { accountId, developerEmail: String(input.developerEmail) });
    await audit({ _action: "google_merchant_connected", accountId: accountId.trim() });
  });
}

export async function saveMerchantImage(mealKey: string, url: string | null): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await setSizeImage(mealKey, url, await imageDeps());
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

/** Saves one section of the store settings; the others stay as saved. Nothing goes to Google until Sync business info. */
export async function saveStoreSection(area: StoreArea, input: Record<string, string>): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    if (!(area in SECTION_KEYS)) throw new ValidationError("Unknown section");
    const cfg = await googleMerchant.get();
    await googleMerchant.update({ store: mergeSection(cfg.store, area, input, publicOrigin()), storeSavedAt: { ...cfg.storeSavedAt, [area]: Date.now() } });
    await audit({ _action: "google_merchant_store_saved", area });
  });
}

export async function clearActivityLog(): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    await clearSyncLog(merchantDeps);
  });
}

export type StorePreview = { returnPolicies: { uri: string; type: string; days: string | null }[]; shipping: string[] };

/** What Merchant Center holds now for the two parts a sync replaces (return policy, delivery), shown before it does. */
export async function previewStoreSync(): Promise<ActionResult<StorePreview>> {
  return staffAction(OPTS, async () => {
    const [policies, shipping] = await Promise.all([currentReturnPolicies(merchantDeps), currentShipping(merchantDeps)]);
    return {
      returnPolicies: policies.map((p) => ({ uri: p.returnPolicyUri ?? "", type: p.policy?.type ?? "", days: p.policy?.days ?? null })),
      shipping: (shipping.services ?? []).map((s) => s.serviceName ?? "Unnamed service"),
    };
  });
}

/** Sends the saved store settings (not unsaved edits in the form) to Merchant Center; progress is in the sync log. */
export async function syncStoreNow(): Promise<ActionResult<{ sent: number; failed: number; firstError: string | null }>> {
  return staffAction(OPTS, async () => {
    const { values, ctx } = await loadStore();
    const result = await syncStore(merchantDeps, values, ctx);
    await audit({ _action: "google_merchant_store_synced", sent: result.sent, failed: result.failed });
    return { sent: result.sent, failed: result.failed, firstError: result.error };
  });
}
