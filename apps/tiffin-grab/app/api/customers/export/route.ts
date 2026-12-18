import { xlsxResponse } from "@/lib/files/export-response";
import { handler } from "@foundry/routes";
import { customerListQuery } from "@/app/(dashboard)/dashboard/customers/list-query";
import { can, requirePermission } from "@/lib/auth/guards.d1";
import { appTodayIso } from "@/lib/dates/today";
import { customerExportRows, parseCustomerExportColumns } from "@/lib/customers/customer-export";
import { getAppSettings } from "@/lib/wire/settings.d1";
import { listCustomersPage } from "@/lib/services/customers.service";

// shortcut: one query capped at 10k customers; page through listCustomersPage if the book outgrows it.
const MAX_ROWS = 10_000;

export const GET = handler(async (request: Request): Promise<Response> => {
  await requirePermission({ customer: ["export"] });
  const canFinance = await can({ finance: ["read"] });
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const columns = parseCustomerExportColumns(params.columns, canFinance);
  const [{ sort, condition, custom }, { timezone }] = await Promise.all([
    customerListQuery(params),
    getAppSettings(),
  ]);
  const { items } = await listCustomersPage(condition, { page: 0, size: MAX_ROWS }, sort, custom, { withPayments: canFinance });
  const { headers, records } = customerExportRows(items, { canFinance, timezone, columns });

  return xlsxResponse(`customers-${appTodayIso(timezone)}.xlsx`, { name: "Customers", headers, records });
});
