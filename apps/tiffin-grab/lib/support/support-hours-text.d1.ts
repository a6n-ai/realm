import type { Db } from "@/db/d1/client";
import { getAppSettingsD1 } from "@/lib/settings/settings.d1";
import { getSupportHoursD1 } from "@/lib/settings/config.d1";
import { publicHoursText } from "./support-hours";

/** null while no hours are set. */
export async function supportHoursTextD1(db: Db): Promise<string | null> {
  const [hours, { timezone }] = await Promise.all([getSupportHoursD1(db), getAppSettingsD1(db)]);
  return publicHoursText(hours, timezone);
}
