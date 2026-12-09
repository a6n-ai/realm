import { createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon, HelpCircleIcon } from "lucide-react";
import Link from "@/lib/web/link";
import { SitePicker } from "@/app/(dashboard)/dashboard/settings/_components/site-picker";
import Loading from "@/app/(dashboard)/dashboard/settings/public-website/(index)/loading";
import { Card, CardContent, CardHeader, PageHeader } from "@/components/ds";
import { loadPublicWebsite } from "../../../../lib/settings-misc.fns";

export const Route = createFileRoute("/dashboard/settings/public-website/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ site: search.site }),
  loader: ({ deps }) => loadPublicWebsite({ data: deps.site }),
  pendingComponent: Loading,
  component: PublicWebsite,
});

function PublicWebsite() {
  const site = Route.useLoaderData();
  return (
    <div className="grid gap-6">
      <PageHeader icon={HelpCircleIcon} title="Public Website" subtitle="Content shown on the public site, editable without a deploy." />
      <SitePicker site={site} href="/dashboard/settings/public-website" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Link href={site === "tiffingrab" ? "/dashboard/settings/public-website/faq" : `/dashboard/settings/public-website/faq?site=${site}`} className="group">
          <Card variant="lift" className="h-full">
            <CardHeader className="flex flex-row items-start justify-between">
              <span className="bg-muted text-muted-foreground flex size-9 items-center justify-center rounded-lg">
                <HelpCircleIcon className="size-5" />
              </span>
              <ArrowRightIcon className="text-muted-foreground size-4" />
            </CardHeader>
            <CardContent>
              <div className="font-medium">FAQ</div>
              <div className="text-muted-foreground text-sm">Questions and answers shown on /faq.</div>
            </CardContent>
          </Card>
        </Link>
      </div>
    </div>
  );
}
