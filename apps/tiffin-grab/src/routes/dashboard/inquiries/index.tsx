import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/web/navigation";
import Loading from "@/app/(dashboard)/dashboard/inquiries/(index)/loading";
import { InquiriesChrome } from "@/app/(dashboard)/dashboard/inquiries/inquiries-chrome";
import { InquiryQueueFrame, InquiryStatsView, LeadQueueView, NewInquiryActions, NextLeadsView, NextRenewalsView } from "@/app/(dashboard)/dashboard/inquiries/list-views";
import { RenewalsQueueView } from "@/app/(dashboard)/dashboard/inquiries/renewals-queue";
import { MarkSectionRead } from "@/components/dashboard/mark-section-read";
import { ME } from "@/lib/list/presets";
import { loadInquiries } from "../../../lib/inquiries.fns";

export const Route = createFileRoute("/dashboard/inquiries/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  // Only a bare landing defaults to the viewer's own inquiries; links carrying filters keep their meaning.
  beforeLoad: ({ search }) => {
    if (Object.keys(search).length === 0) redirect(`/dashboard/inquiries?owner=${ME}`);
  },
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ deps }) => loadInquiries({ data: deps.query }),
  pendingComponent: Loading,
  component: function Inquiries() {
    const page = Route.useLoaderData();
    const search = Route.useSearch();
    return (
      <InquiriesChrome
        addActions={<NewInquiryActions data={page.add} />}
        stats={<InquiryStatsView items={page.stats} />}
        next={
          <>
            {page.nextLeads && <NextLeadsView data={page.nextLeads} />}
            {page.nextRenewals && <NextRenewalsView data={page.nextRenewals} />}
          </>
        }
        queue={
          <InquiryQueueFrame view={page.view} canRenewals={page.canRenewals} owner={search.owner}>
            {page.leads && <LeadQueueView data={page.leads} />}
            {page.renewals && <RenewalsQueueView data={page.renewals} search={search} />}
          </InquiryQueueFrame>
        }
      >
        <MarkSectionRead section="inquiries" />
      </InquiriesChrome>
    );
  },
});
