import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Tooltip } from "@foundry/ui/admin/tooltip";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { toast } from "@foundry/ui/admin/toast";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "@foundry/ui/admin/use-url-filter";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { MailXIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { NotSetUp } from "../../../../components/campaigns/not-set-up";
import { refusalText } from "../../../../components/campaigns/refusal-text";
import { FormDialog } from "../../../../components/page/form-dialog";
import { StatCards } from "../../../../components/page/stat";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { addBlockFn, removeBlockFn, unsubscribedFn } from "../../../../lib/notify/notify.fns";
import { BLOCK_PAGE, type Block } from "../../../../lib/notify/suppressions";

type Search = { q?: string; reason?: string; page?: number };
const REASON_LABEL: Record<Block["reason"], string> = { unsubscribe: "Unsubscribed", bounce: "Bounced", complaint: "Marked as spam", manual: "Blocked by staff" };
const TABS = [{ value: "all", label: "All" }, ...Object.entries(REASON_LABEL).map(([value, label]) => ({ value, label }))];
const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Unsubscribed" }];
const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" });

export const Route = createFileRoute("/app/staff/notifications/unsubscribed")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    q: typeof s.q === "string" && s.q ? s.q.slice(0, 100) : undefined,
    reason: typeof s.reason === "string" && s.reason in REASON_LABEL ? s.reason : undefined,
    page: Number(s.page) > 1 ? Math.floor(Number(s.page)) : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => unsubscribedFn({ data: { q: deps.q, reason: deps.reason, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Unsubscribed" crumbs={crumbs} />
      <UnsubscribedHead />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: UnsubscribedPage,
});

// Also what shows while the list loads, so tabs and search never leave the page.
function UnsubscribedHead({ counts }: { counts?: Record<string, number> }) {
  const [q, setQ] = useUrlFilter("q", { reset: ["page"] });
  return (
    <>
      <SearchTabs param="reason" reset={["page"]} tabs={TABS.map((t) => ({ ...t, count: counts?.[t.value] }))} />
      <Toolbar search={<SearchInput value={q} onChange={setQ} placeholder="Search email address" />} />
    </>
  );
}

function BlockDialog({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  return (
    <FormDialog
      title="Block an address"
      description="No marketing email goes to this address. Order and payment emails still do."
      label="Block"
      success="Address blocked"
      onClose={onClose}
      run={async () => {
        const r = await addBlockFn({ data: { email } });
        return r.ok ? r : { ok: false as const, code: "relay", message: refusalText(r) };
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="block-email">Email address</Label>
        <Input id="block-email" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
    </FormDialog>
  );
}

function UnsubscribedPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useRouter();
  const [blocking, setBlocking] = useState(false);
  if (!data) return <DeniedState />;
  if (!data.setUp)
    return (
      <>
        <PageHeader title="Unsubscribed" crumbs={crumbs} />
        <NotSetUp title="The unsubscribe list is not set up" />
      </>
    );

  const lift = async (b: Block) => {
    const r = await removeBlockFn({ data: { email: b.email, reason: b.reason } });
    if (!r.ok) return toast.error(refusalText(r));
    toast.success(`${b.email} can get marketing email again`);
    await router.invalidate();
  };
  const t = data.summary.total;
  const counts = { all: t.unsubscribe + t.bounce + t.complaint + t.manual, ...t };
  const add = data.canWrite ? (
    <Button prefix={<PlusIcon />} onClick={() => setBlocking(true)}>
      Block an address
    </Button>
  ) : null;
  return (
    <>
      <PageHeader title="Unsubscribed" crumbs={crumbs} actions={add} />
      <div className="px-4 pb-4">
        <StatCards
          items={[
            { label: "Unsubscribed", value: t.unsubscribe, hint: `${data.summary.last30.unsubscribe} in the last 30 days` },
            { label: "Bounced", value: t.bounce, hint: "Addresses that do not exist or are full" },
            { label: "Marked as spam", value: t.complaint, hint: "Never emailed again" },
          ]}
        />
      </div>
      <UnsubscribedHead counts={counts} />
      <Panel>
        <ResourceTable
          label="Blocked addresses"
          rows={data.rows}
          offset={(data.page - 1) * BLOCK_PAGE}
          rowKey={(b) => `${b.email}|${b.reason}|${b.stream ?? ""}`}
          rowLabel={(b) => b.email}
          empty={search.q || search.reason ? "No address matches that." : <EmptyState icon={MailXIcon} title="Nobody has unsubscribed" description="People who use the unsubscribe link in a campaign, or whose address bounces, show up here." />}
          columns={[
            { header: "Email", kind: "name", cell: (b) => b.email },
            { header: "Why", cell: (b) => <Badge variant="outline">{REASON_LABEL[b.reason]}</Badge> },
            { header: "From", secondary: true, cell: (b) => b.campaignName ?? "—" },
            { header: "When", kind: "time", cell: (b) => when.format(b.createdAt) },
            {
              header: "Actions",
              numeric: true,
              cell: (b) =>
                data.canWrite && (b.reason === "bounce" || b.reason === "manual") ? (
                  <Tooltip text="Send email to this address again">
                    <Button variant="ghost" size="sm" onClick={() => void lift(b)}>
                      Allow again
                    </Button>
                  </Tooltip>
                ) : null,
            },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
      {blocking ? <BlockDialog onClose={() => setBlocking(false)} /> : null}
    </>
  );
}
