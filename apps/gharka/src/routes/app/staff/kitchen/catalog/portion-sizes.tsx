import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { ConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { Input } from "@foundry/ui/admin/input";
import { PageLoading } from "@foundry/navigation/page-loading";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { confirmAction } from "@foundry/ui/admin/run-action";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { Field } from "../../../../../components/customers/forms";
import { FormDialog } from "../../../../../components/page/form-dialog";
import { HowItWorks } from "../../../../../components/page/how-it-works";
import { ListToolbar } from "../../../../../components/page/list-toolbar";
import { filterRows, listSearch, usePaged } from "../../../../../components/page/paging";
import { ActionButton, StatusBadge } from "../../../../../components/page/row-actions";
import { errorText } from "../../../../../lib/error-copy";
import { createPortionSizeFn, deletePortionSizeFn, portionSizesFn, updatePortionSizeFn } from "../../../../../lib/portion-sizes/portion-sizes.fns";
import type { PortionSize } from "../../../../../lib/portion-sizes/service";

export const Route = createFileRoute("/app/staff/kitchen/catalog/portion-sizes")({
  validateSearch: (s: Record<string, unknown>) => listSearch(s, "status"),
  loader: () => portionSizesFn(),
  pendingComponent: PortionSizesLoading,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: PortionSizesPage,
});

function PortionSizesLoading() {
  return (
    <div className="grid gap-2">
      <ListToolbar placeholder="Search portion sizes" />
      <PageLoading layout="list" className="px-4 pb-4" />
    </div>
  );
}

function PortionSizesPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [editing, setEditing] = useState<PortionSize | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<PortionSize | null>(null);
  const search = Route.useSearch();
  const paged = usePaged(
    filterRows(data?.sizes ?? [], search, (s) => [s.name, s.key], {
      status: (s, v) => s.active === (v === "active"),
    }),
  );
  if (!data) return <DeniedState />;

  const remove = (id: string) => {
    // confirmAction passes only the code on, so keep the refusal's own words.
    let message: string | undefined;
    return confirmAction(
      async () => {
        const res = await deletePortionSizeFn({ data: { id } });
        if (!res.ok && "message" in res) message = res.message;
        return res;
      },
      "Size deleted",
      () => router.invalidate(),
      (err) => message ?? errorText(err),
    );
  };

  return (
    <div className="grid gap-2 pb-8">
      <HowItWorks>
        <ul>
          <li>A portion size is a name for how big a meal is, such as Small or Large. Its scale says how much of the recipe is cooked: 0.85 cooks 85% of the recipe grams.</li>
          <li>Each plan ticks the sizes it offers in Plans. Customers only see the sizes their plan offers.</li>
          <li>A meal size can only be on sale if its plan offers the size and the size is switched on. A size that is in use cannot be deleted. Switch it off instead, after switching off the meal sizes that use it.</li>
        </ul>
      </HowItWorks>
      <ListToolbar
        placeholder="Search portion sizes"
        facets={[{ key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "retired", label: "Retired" }] }]}
      >
        {data.canEdit ? (
          <Button prefix={<PlusIcon />} onClick={() => setCreating(true)}>
            New size
          </Button>
        ) : null}
      </ListToolbar>
      <Panel>
        <ResourceTable
          label="Portion sizes"
          rows={paged.rows}
          offset={paged.offset}
          rowKey={(s) => s.id}
          empty={data.sizes.length ? "No portion size matches that search." : "No portion sizes yet."}
          columns={[
            { header: "Name", kind: "name", cell: (s) => s.name },
            { header: "Key", secondary: true, cell: (s) => s.key },
            { header: "Scale", numeric: true, cell: (s) => `× ${s.scale / 100}` },
            { header: "Order", numeric: true, secondary: true, cell: (s) => s.sortOrder },
            { header: "Status", cell: (s) => <StatusBadge active={s.active} /> },
            ...(data.canEdit
              ? [{ header: "Actions", numeric: true, cell: (s: PortionSize) => (
                  <span className="flex justify-end gap-1">
                    <ActionButton tip="Edit size" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}>
                      <PencilIcon />
                    </ActionButton>
                    <ActionButton tip="Delete size" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}>
                      <Trash2Icon />
                    </ActionButton>
                  </span>
                ) }]
              : []),
          ]}
        />
      </Panel>
      <Pager page={paged.page} pages={paged.pages} />
      {creating ? <SizeDialog size={null} nextOrder={Math.max(-1, ...data.sizes.map((s) => s.sortOrder)) + 1} onClose={() => setCreating(false)} /> : null}
      {editing ? <SizeDialog key={editing.id} size={editing} nextOrder={editing.sortOrder} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title={`Delete ${deleting.name}?`}
          description="Only a size that nothing uses can be deleted."
          confirmLabel="Delete size"
          onConfirm={() => remove(deleting.id)}
        />
      ) : null}
    </div>
  );
}

/** `size` null makes a new one, placed at `nextOrder`. */
function SizeDialog({ size, nextOrder, onClose }: { size: PortionSize | null; nextOrder: number; onClose: () => void }) {
  const [name, setName] = useState(size?.name ?? "");
  const [scale, setScale] = useState(String((size?.scale ?? 100) / 100));
  const [sortOrder, setSortOrder] = useState(String(nextOrder));
  const [active, setActive] = useState(size?.active ?? true);
  const save = () => {
    const data = { name, scale: Number(scale), sortOrder: Number(sortOrder), active };
    return size ? updatePortionSizeFn({ data: { id: size.id, ...data } }) : createPortionSizeFn({ data });
  };
  return (
    <FormDialog
      title={size ? `Edit ${size.name}` : "New size"}
      description="A scale of 0.85 cooks 85% of the recipe grams."
      run={save}
      success={size ? "Size saved" : "Size added"}
      onClose={onClose}
    >
      <Field id="ps-name" label="Name">
        <Input id="ps-name" required maxLength={64} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ps-scale" label="Scale">
          <Input id="ps-scale" type="number" inputMode="decimal" step="0.01" min={0.1} max={5} required value={scale} onChange={(e) => setScale(e.target.value)} />
        </Field>
        <Field id="ps-order" label="Order">
          <Input id="ps-order" type="number" inputMode="numeric" step={1} min={0} required value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
        Active
      </label>
    </FormDialog>
  );
}
