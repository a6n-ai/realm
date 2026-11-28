import Link from "next/link";
import { ArrowRightIcon, HelpCircleIcon } from "lucide-react";
import { Card, CardContent, CardHeader, PageHeader } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { parseSite } from "@/lib/brand";
import { SitePicker } from "../../_components/site-picker";

// One content type today (FAQ); more public-site content graduates in here
// as its own card once it needs admin editing too.
export default async function PublicWebsitePage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  await requirePagePermission({ settings: ["read"] });
  const site = parseSite(await searchParams);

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
