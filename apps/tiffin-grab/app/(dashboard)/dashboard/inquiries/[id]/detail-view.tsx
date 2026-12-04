import { PageShell } from "@/components/ds";
import type { inquiryDetailData } from "@/lib/inquiries/inquiry-detail.page-data";
import { reassignInquiry } from "../actions";
import { InquiryDetailClient } from "./detail-client";

export function InquiryDetailBody({ data: { reassignStaff, ...data } }: { data: NonNullable<Awaited<ReturnType<typeof inquiryDetailData>>> }) {
  return <InquiryDetailClient {...data} reassign={reassignStaff && { staff: reassignStaff, action: reassignInquiry }} />;
}

export function InquiryDetailView({ data }: { data: Parameters<typeof InquiryDetailBody>[0]["data"] }) {
  return (
    <PageShell>
      <InquiryDetailBody data={data} />
    </PageShell>
  );
}
