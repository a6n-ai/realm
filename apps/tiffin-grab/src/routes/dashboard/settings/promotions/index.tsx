import { createFileRoute } from "@tanstack/react-router";
import { MegaphoneIcon, PlusIcon } from "lucide-react";
import Link from "@/lib/web/link";
import { SitePicker } from "@/app/(dashboard)/dashboard/settings/_components/site-picker";
import Loading from "@/app/(dashboard)/dashboard/settings/promotions/(index)/loading";
import { PromotionRowActions } from "@/app/(dashboard)/dashboard/settings/promotions/promotion-row-actions";
import { EmptyState, PageHeader, SectionCard } from "@/components/ds";
import { Badge } from "@/components/reui/badge";
import { formatEpoch } from "@/lib/format/datetime";
import type { PromotionStatus } from "@/lib/promotions/live";
import { Button } from "@foundry/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import { loadPromotions } from "../../../../lib/settings-misc.fns";

const STATUS: Record<PromotionStatus, { label: string; variant: "success-light" | "info-light" | "warning-light" | "invert-light" }> = {
  live: { label: "Live", variant: "success-light" },
  scheduled: { label: "Scheduled", variant: "info-light" },
  ended: { label: "Ended", variant: "warning-light" },
  off: { label: "Off", variant: "invert-light" },
};

export const Route = createFileRoute("/dashboard/settings/promotions/")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ site: search.site }),
  loader: ({ deps }) => loadPromotions({ data: deps.site }),
  pendingComponent: Loading,
  component: Promotions,
});

function Promotions() {
  const { site, timezone, rows } = Route.useLoaderData();
  const newHref = site === "tiffingrab" ? "/dashboard/settings/promotions/new" : `/dashboard/settings/promotions/new?site=${site}`;
  const day = (ms: number) => formatEpoch(ms, { mode: "date", timeZone: timezone });
  const windowOf = (s: number | null, e: number | null) => (s == null && e == null ? "Always" : `${s != null ? day(s) : "Now"} to ${e != null ? day(e) : "no end"}`);
  return (
    <div className="grid gap-6">
      <PageHeader
        icon={MegaphoneIcon}
        title="Promotions"
        subtitle="Hero sticker, popup and offers carousel on the home page."
        actions={<Button size="sm" render={<Link href={newHref} />}><PlusIcon /> New promotion</Button>}
      />
      <SitePicker site={site} href="/dashboard/settings/promotions" />
      <SectionCard title="All promotions">
        {rows.length === 0 ? (
          <EmptyState
            icon={MegaphoneIcon}
            message="No promotions yet. Until you add one, the home page has no offers section or popup, and the hero sticker shows your best public coupon."
            action={<Button size="sm" render={<Link href={newHref} />}>New promotion</Button>}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Shown in</TableHead>
                <TableHead>Window</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => {
                const s = STATUS[p.status];
                return (
                  <TableRow key={p.publicId}>
                    <TableCell className="font-medium">
                      <Link className="hover:underline" href={`/dashboard/settings/promotions/${p.publicId}`}>{p.title}</Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground capitalize">{p.placements.join(", ") || "-"}</TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">{windowOf(p.startsAt, p.endsAt)}</TableCell>
                    <TableCell><Badge variant={s.variant}>{s.label}</Badge></TableCell>
                    <TableCell><PromotionRowActions publicId={p.publicId} title={p.title} active={p.active} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </SectionCard>
    </div>
  );
}
