import type { Db } from "@/db/d1/client";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { resolveWhatsApp } from "@/lib/services/whatsapp/config.d1";

export async function contactPageDataD1(db: Db) {
  const [{ defaultCountry }, whatsapp] = await Promise.all([getAppSettingsD1(db), resolveWhatsApp("tiffingrab").catch(() => null)]);
  // The Contact page is TiffinGrab's only; the row shows once the site has a WhatsApp number to open.
  return { defaultCountry, whatsapp: Boolean(whatsapp?.href) };
}
