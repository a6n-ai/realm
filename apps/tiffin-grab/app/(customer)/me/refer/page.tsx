import { Suspense } from "react";
import { ReferPageView } from "@/components/customer/refer/refer-page-view";
import { ReferSkeleton } from "@/components/customer/refer/refer-skeleton";
import { ReferView } from "@/components/customer/refer/refer-view";
import { requireCustomerIdOrRedirect } from "@/lib/account/customer";
import { referPageData } from "@/lib/account/refer.page-data";

export default async function ReferPage() {
  const userId = await requireCustomerIdOrRedirect();
  return (
    <ReferPageView>
      <Suspense fallback={<ReferSkeleton />}>
        <ReferData userId={userId} />
      </Suspense>
    </ReferPageView>
  );
}

async function ReferData({ userId }: { userId: bigint }) {
  return <ReferView {...await referPageData(userId)} />;
}
