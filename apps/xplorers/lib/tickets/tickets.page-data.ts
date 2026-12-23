import { getAppClock } from "@/lib/services/app-settings.service";
import { ticketsService } from "@/lib/services/tickets.service";

export async function ticketsListPageData() {
  const [{ timezone }, rows] = await Promise.all([getAppClock(), ticketsService.listForStaff()]);
  return {
    timezone,
    rows: rows.map((t) => ({
      publicId: t.publicId,
      subject: t.subject,
      category: t.category,
      status: t.status,
      updatedAt: t.updatedAt,
      customerName: t.customerName,
      customerEmail: t.customerEmail,
    })),
  };
}
