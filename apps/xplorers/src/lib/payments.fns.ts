import { createServerFn } from "@tanstack/react-start";
import { listSearch } from "@/lib/list-search";
import { ledgerPageData, paymentsPageData } from "@/lib/payments/payments.page-data";
import { guardAdmin } from "./guarded";

const paymentsSearch = listSearch("status", "method");
const ledgerSearch = listSearch("type", "direction");

// Every handler below asks for the admin role first: the Next layout of /dashboard/payments did, before each page.

/** The area's gate: the layout route runs it before any child loader. */
export const checkPaymentsAccess = createServerFn({ method: "GET" }).handler(async () => {
  await guardAdmin();
  return null;
});

export const loadAllPayments = createServerFn({ method: "GET" })
  .validator(paymentsSearch)
  .handler(async ({ data }) => {
    await guardAdmin();
    return paymentsPageData("all", data);
  });

export const loadPendingPayments = createServerFn({ method: "GET" })
  .validator(paymentsSearch)
  .handler(async ({ data }) => {
    await guardAdmin();
    return paymentsPageData("requests", data);
  });

export const loadPaymentsLedger = createServerFn({ method: "GET" })
  .validator(ledgerSearch)
  .handler(async ({ data }) => {
    await guardAdmin();
    return ledgerPageData(data);
  });
