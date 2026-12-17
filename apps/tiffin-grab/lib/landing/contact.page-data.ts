import { getAppSettings } from "@/lib/settings";
import { resolveWhatsApp } from "@/lib/services/whatsapp/config";

export async function contactPageData() {
  const [{ defaultCountry }, whatsapp] = await Promise.all([getAppSettings(), resolveWhatsApp("tiffingrab").catch(() => null)]);
  // The Contact page is TiffinGrab's only; the row shows once the site has a WhatsApp number to open.
  return { defaultCountry, whatsapp: Boolean(whatsapp?.href) };
}
