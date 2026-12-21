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
import { Panel } from "@foundry/ui/admin/panel";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon, LifeBuoyIcon, ListTreeIcon, PlusIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Field } from "../../../../components/customers/forms";
import { SupportHoursForm } from "../../../../components/settings/support-hours-form";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../components/page/paging";
import { errorText } from "../../../../lib/error-copy";
import type { TicketCategory, TicketSubcategory } from "../../../../lib/tickets/categories";
import { supportHoursFn } from "../../../../lib/settings/settings.fns";
import { saveTicketCategoryFn, ticketCategoriesFn } from "../../../../lib/tickets/tickets.fns";

// `category` set: that category's sub-categories are shown instead of the category list.
export const Route = createFileRoute("/app/staff/settings/support")({
  validateSearch: (s: Record<string, unknown>): { q?: string; page?: number; status?: string; category?: string } => ({ ...listSearch(s, "status"), category: typeof s.category === "string" ? s.category.slice(0, 40) : undefined }),
  loader: async () => {
    const [tickets, hours] = await Promise.all([ticketCategoriesFn(), supportHoursFn()]);
    return tickets && hours ? { ...tickets, hours } : null;
  },
  pendingComponent: () => (
    <div className="grid gap-3">
      <ListToolbar placeholder="Search categories" />
      <ListSkeleton />
    </div>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: SupportSettingsPage,
});

const STATUS_FACETS = [{ key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "off", label: "Off" }] }];

/** Both lists here search by name and filter by on or off, one page at a time. */
function useList<T extends { name: string; active: boolean }>(rows: T[]) {
  return usePaged(filterRows(rows, Route.useSearch(), (r) => [r.name], { status: (r, v) => r.active === (v === "active") }));
}

const status = (active: boolean) => (active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Off</Badge>);

type Editing = { parentKey?: string; item: TicketSubcategory | null };

function SupportSettingsPage() {
  const data = Route.useLoaderData();
  const { category } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [editing, setEditing] = useState<Editing | null>(null);
  if (!data) return <DeniedState />;
  const parent = category ? data.categories.find((c) => c.key === category) : undefined;

  return (
    <>
      {parent ? (
        <Subcategories parent={parent} canUpdate={data.canUpdate} onBack={() => void navigate({ search: {} })} onEdit={(item) => setEditing({ parentKey: parent.key, item })} />
      ) : (
        <div className="grid gap-6">
          <Categories categories={data.categories} canUpdate={data.canUpdate} onOpen={(key) => void navigate({ search: { category: key } })} onEdit={(item) => setEditing({ item })} />
          <SupportHoursForm hours={data.hours.hours} timeZone={data.hours.timeZone} canUpdate={data.hours.canUpdate} />
        </div>
      )}
      {editing ? <CategoryDialog editing={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function Categories({ categories, canUpdate, onOpen, onEdit }: { categories: TicketCategory[]; canUpdate: boolean; onOpen: (key: string) => void; onEdit: (c: TicketCategory | null) => void }) {
  const add = canUpdate ? (
    <Button onClick={() => onEdit(null)} prefix={<PlusIcon />}>
      New category
    </Button>
  ) : null;
  const paged = useList(categories);
  return (
    <section aria-label="Ticket categories" className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-prose text-sm text-muted-foreground">What customers and staff file a support ticket under. Switching one off hides it from forms; tickets that already use it keep it.</p>
        {add}
      </div>
      <ListToolbar placeholder="Search categories" facets={STATUS_FACETS} />
      <Panel flush>
        <ResourceTable
          label="Ticket categories"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(c) => c.key}
          rowLabel={(c) => c.name}
          menu={(c) => [
            { label: "Sub-categories", onSelect: () => onOpen(c.key) },
            { label: "Edit", onSelect: () => onEdit(c), hidden: !canUpdate },
          ]}
          empty={categories.length ? "No category matches that search." : <EmptyState icon={LifeBuoyIcon} title="No categories" description="Add what customers can ask for help with." action={add} />}
          columns={[
            { header: "Name", kind: "name", cell: (c) => c.name },
            { header: "Sub-categories", secondary: true, cell: (c) => c.subcategories.filter((s) => s.active).length },
            { header: "Status", cell: (c) => status(c.active) },
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
    </section>
  );
}

function Subcategories({ parent, canUpdate, onBack, onEdit }: { parent: TicketCategory; canUpdate: boolean; onBack: () => void; onEdit: (s: TicketSubcategory | null) => void }) {
  const add = canUpdate ? (
    <Button onClick={() => onEdit(null)} prefix={<PlusIcon />}>
      New sub-category
    </Button>
  ) : null;
  const paged = useList(parent.subcategories);
  return (
    <section aria-label={`${parent.name} sub-categories`} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onBack} prefix={<ArrowLeftIcon />}>
            Categories
          </Button>
          <h2 className="text-sm font-medium">{parent.name}</h2>
          {parent.active ? null : status(false)}
        </div>
        {add}
      </div>
      <ListToolbar placeholder="Search sub-categories" facets={STATUS_FACETS} />
      <Panel flush>
        <ResourceTable
          label={`${parent.name} sub-categories`}
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(s) => s.key}
          rowLabel={(s) => s.name}
          menu={(s) => [{ label: "Edit", onSelect: () => onEdit(s), hidden: !canUpdate }]}
          empty={parent.subcategories.length ? "No sub-category matches that search." : <EmptyState icon={ListTreeIcon} title="No sub-categories" description="Tickets in this category are filed without one." action={add} />}
          columns={[
            { header: "Name", kind: "name", cell: (s) => s.name },
            { header: "Status", cell: (s) => status(s.active) },
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
    </section>
  );
}

function CategoryDialog({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const router = useRouter();
  const { parentKey, item } = editing;
  const noun = parentKey ? "sub-category" : "category";
  const [name, setName] = useState(item?.name ?? "");
  const [active, setActive] = useState(item?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await saveTicketCategoryFn({ data: { parentKey, key: item?.key, name, active } });
      if (!res.ok) return setError(res.code === "duplicate" ? `A ${noun} with that name already exists.` : errorText(new Error(res.code)));
      toast.success(item ? "Saved" : `${noun[0]!.toUpperCase()}${noun.slice(1)} added`);
      await router.invalidate();
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog open onOpenChange={(o) => !o && onClose()} title={item ? `Edit ${item.name}` : `New ${noun}`} description="Shown on the staff and customer ticket forms.">
      <form onSubmit={submit} className="grid gap-4">
        <Field id="tkc-name" label="Name">
          <Input id="tkc-name" required autoFocus maxLength={60} placeholder={parentKey ? "Late delivery" : "Delivery"} value={name} onChange={(e) => setName(e.target.value)} />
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
            {item ? "Save" : `Add ${noun}`}
          </Button>
        </div>
      </form>
    </ResponsiveDialog>
  );
}
