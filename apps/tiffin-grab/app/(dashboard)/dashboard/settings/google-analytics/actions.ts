"use server";

import { ValidationError } from "@foundry/commons";
import { getAppSettings } from "@/lib/wire/settings.d1";
import type { ActionResult } from "@/lib/actions/action-result";
import { staffAction } from "@/lib/actions/staff-action.d1";
import { currentUserId } from "@/lib/services/session-user.d1";
import { recordAudit } from "@/lib/wire/site-audit.d1";
import { GA_ID_RE, sendGaEvent } from "@foundry/google-analytics";
import { GA_SETTINGS_HREF } from "@foundry/google-analytics/plugin";
import { forSite } from "@/lib/services/google-analytics/config.d1";
import { parseSite } from "@/lib/brand";
import { requestBrowser } from "@/lib/services/tracking.d1";

const OPTS = { guard: { settings: ["write"] }, revalidate: [GA_SETTINGS_HREF, "/dashboard/settings/integrations"] } as const;

export async function saveGaSettings(input: { measurementId: string; apiSecret: string }, siteKey?: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const site = parseSite(siteKey);
    const googleAnalytics = forSite(site);
    const measurementId = input.measurementId.trim().toUpperCase();
    const secret = input.apiSecret.trim();
    if (!GA_ID_RE.test(measurementId)) throw new ValidationError("Measurement ID starts with G-, like G-AB12CD34EF");
    if (secret && !/^[A-Za-z0-9_-]{10,100}$/.test(secret)) throw new ValidationError("That does not look like a Measurement Protocol API secret");

    const sealed = secret ? googleAnalytics.apiSecret.seal(secret) : undefined;
    if (sealed === null) throw new ValidationError("Server is missing INTEGRATIONS_ENCRYPTION_KEY, so the secret cannot be stored safely");

    try {
      await googleAnalytics.update({ measurementId, ...(sealed ? { apiSecret: sealed } : {}) });
    } catch (e) {
      throw new ValidationError(e instanceof Error ? e.message : "Could not save");
    }

    await recordAudit({
      entity: "integrations",
      entityPublicId: "googleAnalytics",
      operation: "update",
      changes: { _action: "google_analytics_settings", site, measurementId, secretChanged: Boolean(sealed) },
      createdBy: await currentUserId(),
    });
  });
}

export async function removeGaSecret(siteKey?: string): Promise<ActionResult> {
  return staffAction(OPTS, async () => {
    const site = parseSite(siteKey);
    try {
      await forSite(site).update({ apiSecret: null });
    } catch (e) {
      throw new ValidationError(e instanceof Error ? e.message : "Could not remove the secret");
    }
    await recordAudit({
      entity: "integrations",
      entityPublicId: "googleAnalytics",
      operation: "update",
      changes: { _action: "google_analytics_secret_removed", site },
      createdBy: await currentUserId(),
    });
  });
}

/**
 * Validates a sample purchase against Google's debug endpoint (records nothing), then sends one
 * debug_mode event so it shows in GA → Admin → DebugView without touching reports.
 */
export async function sendGaTestEvent(siteKey?: string): Promise<ActionResult<{ problems?: string[] }>> {
  return staffAction({ guard: { settings: ["write"] } }, async (): Promise<{ problems?: string[] }> => {
    const { gaClientId } = await requestBrowser();
    const { currency } = await getAppSettings();
    const event = { name: "settings_test", params: { value: 1, currency } };
    const conn = await forSite(parseSite(siteKey)).connection();
    const check = await sendGaEvent(conn, { clientId: gaClientId, event }, { validate: true });
    if (!check.ok) throw new ValidationError(check.error);
    const problems = (check.validationMessages ?? []).map((m) => m.description);
    if (problems.length) return { problems };
    const sent = await sendGaEvent(conn, { clientId: gaClientId, event }, { debug: true });
    if (!sent.ok) throw new ValidationError(sent.error);
    return {};
  });
}
