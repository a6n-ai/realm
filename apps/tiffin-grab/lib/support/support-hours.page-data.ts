import { getAppSettings } from "@/lib/wire/settings.d1";
import { supportHoursView, type SupportHoursView } from "@/lib/support/support-hours";
import { getSupportHours } from "@/lib/support/support-hours-settings";

export async function loadSupportHoursView(): Promise<SupportHoursView | null> {
  const [{ timezone }, hours] = await Promise.all([getAppSettings(), getSupportHours()]);
  return supportHoursView(hours, timezone);
}
