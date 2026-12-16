import { withListDates } from "@/lib/list/default-month";
import { parseCustomerList } from "@/lib/customers/customer-list-query.pure";

export { parseCustomerList };

/** The Customers listing's filters, sort and page from the URL. The page and its Excel export share it, so both list the same rows. */
export async function customerListQuery(raw: Record<string, string | undefined>) {
  return parseCustomerList(await withListDates(raw));
}
