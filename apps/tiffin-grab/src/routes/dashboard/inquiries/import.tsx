import { createFileRoute } from "@tanstack/react-router";
import { ImportInquiriesView } from "@/app/(dashboard)/dashboard/inquiries/import/import-view";
import Loading from "@/app/(dashboard)/dashboard/inquiries/import/loading";
import { loadInquiryImport } from "../../../lib/inquiries.fns";

export const Route = createFileRoute("/dashboard/inquiries/import")({
  loader: () => loadInquiryImport(),
  pendingComponent: Loading,
  component: function ImportInquiries() {
    return <ImportInquiriesView sources={Route.useLoaderData()} />;
  },
});
