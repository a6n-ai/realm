import { getAppSettings } from "@/lib/settings";
import { supportHoursView, type SupportHoursView } from "@/lib/support/support-hours";
import { getSupportHours } from "@/lib/support/support-hours-settings";

/** The customer-facing support hours right now, or null until staff set them. */
export async function loadSupportHoursView(): Promise<SupportHoursView | null> {
  const [{ timezone }, hours] = await Promise.all([getAppSettings(), getSupportHours()]);
  return supportHoursView(hours, timezone);
}
