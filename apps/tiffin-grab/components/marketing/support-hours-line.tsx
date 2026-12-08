import { dateTimeFormat } from "@foundry/commons/util/intl-format";
import { getAppSettings } from "@/lib/settings";
import { publicHoursLine } from "@/lib/support/support-hours";
import { getSupportHours } from "@/lib/support/support-hours-settings";

/** null while no hours are set. */
export async function supportHoursText(): Promise<string | null> {
  const line = publicHoursLine(await getSupportHours());
  if (!line) return null;
  const { timezone } = await getAppSettings();
  const zone = dateTimeFormat("en-CA", { timeZone: timezone, timeZoneName: "shortGeneric" }).formatToParts(0).find((p) => p.type === "timeZoneName")?.value;
  return zone ? `${line} (${zone})` : line;
}

export async function SupportHoursLine({ render }: { render: (line: string) => React.ReactNode }) {
  const text = await supportHoursText();
  return text ? render(text) : null;
}
