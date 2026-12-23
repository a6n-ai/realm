import { createServerFn } from "@tanstack/react-start";
import { ticketPageData } from "@/lib/customer/support.page-data";
import { ticketsListPageData } from "@/lib/tickets/tickets.page-data";
import { staffSession } from "./guarded";

export const loadTickets = createServerFn({ method: "GET" }).handler(async () => {
  await staffSession();
  return ticketsListPageData();
});

export const loadTicket = createServerFn({ method: "GET" })
  .validator((id: unknown) => {
    if (typeof id !== "string" || id.length > 64) throw new Error("Bad request");
    return id;
  })
  .handler(async ({ data }) => {
    await staffSession();
    return ticketPageData(data);
  });
