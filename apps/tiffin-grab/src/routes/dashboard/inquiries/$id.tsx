import { createFileRoute } from "@tanstack/react-router";
import { InquiryDetailView } from "@/app/(dashboard)/dashboard/inquiries/[id]/detail-view";
import Loading from "@/app/(dashboard)/dashboard/inquiries/[id]/loading";
import { loadInquiry } from "../../../lib/inquiries.fns";

export const Route = createFileRoute("/dashboard/inquiries/$id")({
  // The detail reads ?convert=1 itself.
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loader: ({ params }) => loadInquiry({ data: params.id }),
  pendingComponent: Loading,
  component: function Inquiry() {
    const data = Route.useLoaderData();
    return <InquiryDetailView key={data.inquiryId} data={data} />;
  },
});
