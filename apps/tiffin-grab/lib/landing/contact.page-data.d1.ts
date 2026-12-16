import type { Db } from "@/db/d1/client";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";

export async function contactPageDataD1(db: Db) {
  const { defaultCountry } = await getAppSettingsD1(db);
  return { defaultCountry };
}
