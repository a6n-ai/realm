import { Await, createFileRoute } from "@tanstack/react-router";
import { Suspense } from "react";
import { GoogleMerchantView } from "@/app/(dashboard)/dashboard/settings/google-merchant/google-merchant-view";
import { GoogleStatusSkeleton, GoogleStatusView } from "@/app/(dashboard)/dashboard/settings/google-merchant/google-status";
import Loading from "@/app/(dashboard)/dashboard/settings/google-merchant/loading";
import { loadGoogleMerchant } from "../../../lib/google-merchant.fns";

export const Route = createFileRoute("/dashboard/settings/google-merchant")({
  preload: false,
  loader: () => loadGoogleMerchant(),
  pendingComponent: Loading,
  component: function GoogleMerchant() {
    const { status, ...page } = Route.useLoaderData();
    return (
      <GoogleMerchantView
        {...page}
        status={
          <Suspense fallback={<GoogleStatusSkeleton />}>
            <Await promise={status}>{(s) => <GoogleStatusView status={s} />}</Await>
          </Suspense>
        }
      />
    );
  },
});
