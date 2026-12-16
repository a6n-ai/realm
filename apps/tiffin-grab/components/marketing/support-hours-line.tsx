import { getAppSettings } from "@/lib/settings";
import { publicHoursText } from "@/lib/support/support-hours";
import { getSupportHours } from "@/lib/support/support-hours-settings";

/** null while no hours are set. */
export async function supportHoursText(): Promise<string | null> {
  return publicHoursText(await getSupportHours(), (await getAppSettings()).timezone);
}

export async function SupportHoursLine({ render }: { render: (line: string) => React.ReactNode }) {
  const text = await supportHoursText();
  return text ? render(text) : null;
}
