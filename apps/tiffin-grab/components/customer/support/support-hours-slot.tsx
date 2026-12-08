import { loadSupportHoursView } from "@/lib/support/support-hours.page-data";
import { SupportHoursNote } from "./support-hours";

/** Server slot for pages: renders nothing until staff set the hours. */
export async function SupportHoursSlot({ compact = false }: { compact?: boolean }) {
  const view = await loadSupportHoursView();
  return view ? <SupportHoursNote view={view} compact={compact} /> : null;
}
