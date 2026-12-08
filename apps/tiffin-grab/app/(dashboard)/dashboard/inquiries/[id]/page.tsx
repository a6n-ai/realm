import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PageShell } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { inquiryDetailData } from "@/lib/inquiries/inquiry-detail.page-data";
import { InquiryDetailBody } from "./detail-view";
import { InquiryDetailSkeleton } from "./inquiry-detail-skeleton";

export default function InquiryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <PageShell>
      <Suspense fallback={<InquiryDetailSkeleton />}>
        <InquiryDetail params={params} />
      </Suspense>
    </PageShell>
  );
}

async function InquiryDetail({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ inquiry: ["read"] });
  const data = await inquiryDetailData((await params).id);
  if (!data) notFound();
  return <InquiryDetailBody data={data} />;
}
