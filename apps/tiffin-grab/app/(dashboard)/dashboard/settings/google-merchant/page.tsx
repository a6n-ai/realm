import { Suspense } from "react";
import { requirePagePermission } from "@/lib/auth/guards";
import { merchantDeps } from "@/lib/google/merchant/config";
import { googleMerchantPageData } from "@/lib/google/merchant/settings.page-data";
import { merchantStatus } from "@/lib/google/merchant/status";
import { GoogleMerchantView } from "./google-merchant-view";
import { GoogleStatusSkeleton, GoogleStatusView } from "./google-status";

async function GoogleStatus() {
  return <GoogleStatusView status={await merchantStatus(merchantDeps)} />;
}

export default async function GoogleMerchantSettingsPage() {
  await requirePagePermission({ settings: ["read"] });
  return (
    <GoogleMerchantView
      {...await googleMerchantPageData()}
      status={
        <Suspense fallback={<GoogleStatusSkeleton />}>
          <GoogleStatus />
        </Suspense>
      }
    />
  );
}
