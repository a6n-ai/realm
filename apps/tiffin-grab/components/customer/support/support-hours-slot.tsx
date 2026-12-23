import { loadSupportHoursView } from "@/lib/wire/customer-pages.d1";
import { SupportHoursNote } from "./support-hours";

/** Renders nothing until staff set the hours. */
export async function SupportHoursSlot({ compact = false }: { compact?: boolean }) {
  const view = await loadSupportHoursView();
  return view ? <SupportHoursNote view={view} compact={compact} /> : null;
}
