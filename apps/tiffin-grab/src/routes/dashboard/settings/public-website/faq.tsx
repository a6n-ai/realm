import { createFileRoute } from "@tanstack/react-router";
import { HelpCircleIcon } from "lucide-react";
import { SitePicker } from "@/app/(dashboard)/dashboard/settings/_components/site-picker";
import Loading from "@/app/(dashboard)/dashboard/settings/public-website/faq/loading";
import { FaqManager } from "@/app/(dashboard)/dashboard/settings/public-website/faq/manager";
import { PageHeader } from "@/components/ds";
import { loadFaqs } from "../../../../lib/settings-pages.fns";

export const Route = createFileRoute("/dashboard/settings/public-website/faq")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ site: search.site }),
  loader: ({ deps }) => loadFaqs({ data: deps.site }),
  pendingComponent: Loading,
  component: function Faq() {
    const { faqs, site } = Route.useLoaderData();
    return (
      <div className="grid gap-6">
        <PageHeader icon={HelpCircleIcon} title="FAQ" subtitle="Questions and answers shown on the public /faq page." />
        <SitePicker site={site} href="/dashboard/settings/public-website/faq" />
        <FaqManager faqs={faqs} site={site} />
      </div>
    );
  },
});
