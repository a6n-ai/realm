import { RenewPageView } from "@/components/renew/renew-page-view";
import { requireCustomerIdOrRedirect } from "@/lib/account/customer";
import { renewPageData, type RenewParams } from "@/lib/renewals/renew.page-data";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

export default async function RenewPlanPage({ searchParams }: { searchParams: Promise<RenewParams> }) {
  const userId = await requireCustomerIdOrRedirect();
  const params = await searchParams;
  return <RenewPageView data={await renewPageData(userId, await resolveRequestOrg(), params)} />;
}
