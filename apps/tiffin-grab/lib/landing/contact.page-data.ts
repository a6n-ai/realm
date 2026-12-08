import { getAppSettings } from "@/lib/settings";

export async function contactPageData() {
  const { defaultCountry } = await getAppSettings();
  return { defaultCountry };
}
