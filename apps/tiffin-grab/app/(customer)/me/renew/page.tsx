import type { Metadata } from "next";
import { RenewPageView } from "@/components/renew/renew-page-view";
import { requireCustomerIdOrRedirect } from "@/lib/account/customer";
import { renewForm, renewMeta } from "@/lib/health-form/page-meta";
import { renewPageData, type RenewParams } from "@/lib/renewals/renew.page-data";
import { currentUserId } from "@/lib/services/session-service";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";

// No redirect here: the page itself sends a signed-out visitor to sign in.
export async function generateMetadata(): Promise<Metadata> {
  const userId = await currentUserId();
  return userId == null ? {} : renewMeta((await renewForm(userId)).kind);
}

export default async function RenewPlanPage({ searchParams }: { searchParams: Promise<RenewParams> }) {
  const userId = await requireCustomerIdOrRedirect();
  const params = await searchParams;
  return <RenewPageView data={await renewPageData(userId, await resolveRequestOrg(), params)} />;
}
