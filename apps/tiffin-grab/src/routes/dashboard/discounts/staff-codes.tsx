import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/discounts/staff-codes/loading";
import { StaffCodes } from "@/app/(dashboard)/dashboard/discounts/staff-codes/staff-codes";
import { staffCodesSpec } from "../../../components/discount-specs";
import { loadStaffCodes } from "../../../lib/discounts.fns";

export const Route = createFileRoute("/dashboard/discounts/staff-codes")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadStaffCodes({ data: deps.query }),
  pendingComponent: Loading,
  component: function StaffCodesPage() {
    const { issuers, ...table } = Route.useLoaderData();
    return <StaffCodes {...table} spec={staffCodesSpec(issuers)} />;
  },
});
