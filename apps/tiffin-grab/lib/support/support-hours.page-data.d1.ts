import type { Db } from "@/db/d1/client";
import { getSupportHoursD1 } from "@/lib/settings/config.d1";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { supportHoursView, type SupportHoursView } from "@/lib/support/support-hours";

export async function loadSupportHoursViewD1(db: Db): Promise<SupportHoursView | null> {
  const [{ timezone }, hours] = await Promise.all([getAppSettingsD1(db), getSupportHoursD1(db)]);
  return supportHoursView(hours, timezone);
}
