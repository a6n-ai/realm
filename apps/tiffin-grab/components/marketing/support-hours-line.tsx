import { dateTimeFormat } from "@foundry/commons/util/intl-format";
import { getAppSettings } from "@/lib/settings";
import { publicHoursLine } from "@/lib/support/support-hours";
import { getSupportHours } from "@/lib/support/support-hours-settings";

/** The support hours set in the dashboard, as public pages state them. Renders nothing while none are set. */
export async function SupportHoursLine({ render }: { render: (line: string) => React.ReactNode }) {
  const line = publicHoursLine(await getSupportHours());
  if (!line) return null;
  const { timezone } = await getAppSettings();
  const zone = dateTimeFormat("en-CA", { timeZone: timezone, timeZoneName: "shortGeneric" }).formatToParts(0).find((p) => p.type === "timeZoneName")?.value;
  return render(zone ? `${line} (${zone})` : line);
}
