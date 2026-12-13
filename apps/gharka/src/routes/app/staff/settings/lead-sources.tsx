import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { FormError } from "@foundry/ui/admin/form-error";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon, SproutIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { Panel } from "@foundry/ui/admin/panel";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../components/page/paging";
import { errorText } from "../../../../lib/error-copy";
import { leadSourcesFn, saveSourceFn } from "../../../../lib/lead-sources/lead-sources.fns";
import type { LeadSource } from "../../../../lib/lead-sources/schemas";

export const Route = createFileRoute("/app/staff/settings/lead-sources")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "status"),
  loader: () => leadSourcesFn(),
  pendingComponent: () => (
    <div className="grid gap-2">
      {/* The settings page already pads its content; the toolbar pads itself too. */}
      <div className="-mx-4">
        <ListToolbar placeholder="Search lead sources" />
      </div>
      <ListSkeleton />
    </div>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: LeadSourcesPage,
});

function LeadSourcesPage() {
  const data = Route.useLoaderData();
  const [editing, setEditing] = useState<LeadSource | "new" | null>(null);
  const search = Route.useSearch();
  const paged = usePaged(filterRows(data?.sources ?? [], search, (s) => [s.name], { status: (s, v) => s.active === (v === "active") }));
  if (!data) return <DeniedState />;
  const add = data.canUpdate ? (
    <Button onClick={() => setEditing("new")} prefix={<PlusIcon />}>
      New source
    </Button>
  ) : null;
  return (
    <>
    <section aria-label="Lead sources" className="grid gap-2">
      <p className="max-w-prose text-sm text-muted-foreground">Where customers and leads come from. Switching one off hides it from forms; records that already use it keep it.</p>
      <div className="-mx-4">
        <ListToolbar placeholder="Search lead sources" facets={[{ key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "off", label: "Off" }] }]}>
          {add}
        </ListToolbar>
      </div>
      <Panel flush>
        <ResourceTable
          label="Lead sources"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(s) => s.key}
          rowLabel={(s) => s.name}
          menu={(s) => [{ label: "Edit", onSelect: () => setEditing(s), hidden: !data.canUpdate }]}
          empty={data.sources.length ? "No source matches that search." : <EmptyState icon={SproutIcon} title="No sources" description="Add where your customers come from." action={add} />}
          columns={[
            { header: "Name", kind: "name", cell: (s) => s.name },
            { header: "Status", cell: (s) => (s.active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Off</Badge>) },
          ]}
        />
      </Panel>
      <div className="-mx-4 empty:hidden">
        <Pager page={paged.page} pages={paged.pages} />
      </div>
    </section>
      {editing ? <SourceDialog source={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function SourceDialog({ source, onClose }: { source: LeadSource | null; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(source?.name ?? "");
  const [active, setActive] = useState(source?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await saveSourceFn({ data: { key: source?.key, name, active } });
      if (!res.ok) return setError(res.code === "duplicate" ? "A source with that name already exists." : errorText(new Error(res.code)));
      toast.success(source ? "Source saved" : "Source added");
      await router.invalidate();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={source ? `Edit ${source.name}` : "New source"} description="Shown on lead and customer forms.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="src-name" label="Name">
          <Input id="src-name" required autoFocus maxLength={60} placeholder="Food festival" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} /> Active
        </Label>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {source ? "Save" : "Add source"}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
