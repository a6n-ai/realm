import { getAppSettings } from "@/lib/wire/settings.d1";

export async function contactPageData() {
  const { defaultCountry } = await getAppSettings();
  return { defaultCountry };
}
