import { BreadcrumbSchema } from "@/components/landing/breadcrumb-schema";
import { ReferContent } from "@/components/landing/refer/refer-content";
import type { referPageDataD1 as referPageData } from "@/lib/landing/refer.page-data.d1";

export function ReferPageView({ offer, extras, origin }: Awaited<ReturnType<typeof referPageData>> & { origin?: string }) {
  return (
    <>
      <BreadcrumbSchema name="Refer a friend" path="/refer" origin={origin} />
      <ReferContent offer={offer} extras={extras} />
    </>
  );
}
