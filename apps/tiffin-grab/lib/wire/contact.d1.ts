// The public contact form as the app calls it: same names as `lib/landing/contact-actions` and `inquiry-intake`, so the entry points only
// change their import path. The global db and the D1 inquiries, tracking and abuse-guard pieces are bound here once.
import { db } from "@/db/d1/client";
import { publicWriteRefusalD1 } from "@/lib/auth/public-write-guard.d1";
import { loadCatalogSnapshotCachedD1 } from "@/lib/catalog/load.d1";
import { intakeWith, type ContactInput } from "@/lib/landing/inquiry-intake-core";
import { trackConversion } from "@/lib/services/tracking.d1";
import { getAppSettingsD1, getDefaultCountrySettingD1 } from "@/lib/settings/settings.d1";
import { inquiriesService } from "./inquiries.d1";

export type { ContactInput };

export const recordWebsiteInquiry = intakeWith({
  phoneCountry: async () => (await getDefaultCountrySettingD1(db)) ?? "CA",
  zones: async () => (await loadCatalogSnapshotCachedD1(db, await getAppSettingsD1(db))).zones,
  createOrFold: (values, opts) => inquiriesService.createOrFold(values, opts),
  trackConversion,
});

// A refusal comes back as `{ error }`, never thrown.
export async function createWebsiteInquiry(
  input: ContactInput,
  opts?: { detailsSource?: "website" | "waitlist" },
): Promise<{ ok: true; waitlisted: boolean } | { error: string }> {
  // Honeypot bots skip the check too: a filled `company` field is accepted silently, with no write.
  if (!input.company?.trim()) {
    const refusal = await publicWriteRefusalD1(db, "inquiry", input.captchaToken, 20);
    if (refusal) return { error: refusal };
  }
  return recordWebsiteInquiry(input, opts);
}
