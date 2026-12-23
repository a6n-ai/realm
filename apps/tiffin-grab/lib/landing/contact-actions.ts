"use server";

import { publicWriteRefusal } from "@/lib/wire/order-form.d1";
import { recordWebsiteInquiry, type ContactInput } from "@/lib/wire/contact.d1";

export type { ContactInput };

// A refusal comes back as `{ error }`, never thrown.
export async function createWebsiteInquiry(
  input: ContactInput,
  opts?: { detailsSource?: "website" | "waitlist" },
): Promise<{ ok: true; waitlisted: boolean } | { error: string }> {
  // Honeypot bots skip the check too: a filled `company` field is accepted silently, with no write.
  if (!input.company?.trim()) {
    const refusal = await publicWriteRefusal("inquiry", input.captchaToken, 20);
    if (refusal) return { error: refusal };
  }
  return recordWebsiteInquiry(input, opts);
}
