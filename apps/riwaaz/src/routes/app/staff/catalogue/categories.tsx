import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PlusIcon, TagsIcon } from "lucide-react";
import { useState } from "react";
import { CategoryDialog } from "../../../../components/catalogue/forms";
import { PageHeader } from "../../../../components/shell/page-header";
import { categoriesFn } from "../../../../lib/catalog/catalog.fns";
import type { CategoryRow } from "../../../../lib/catalog/service";
import { errorText } from "../../../../lib/error-copy";

export const Route = createFileRoute("/app/staff/catalogue/categories")({
  loader: () => categoriesFn(),
  pendingComponent: () => <ListSkeleton />,
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: CategoriesPage,
});

function CategoriesPage() {
  const data = Route.useLoaderData();
  const [editing, setEditing] = useState<CategoryRow | "new" | null>(null);
  if (!data) return <DeniedState />;
  const add = data.canUpdate ? (
    <Button onClick={() => setEditing("new")} prefix={<PlusIcon />}>
      New category
    </Button>
  ) : null;
  return (
    <>
      <PageHeader title="Categories" crumbs={[{ label: "Catalogue", to: "/app/staff/catalogue" }, { label: "Categories" }]} actions={add} />
      <Panel>
        <ResourceTable
          label="Categories"
          rows={data.categories}
          offset={0}
          rowKey={(c) => c.id}
          rowLabel={(c) => c.name}
          empty={<EmptyState icon={TagsIcon} title="No categories yet" description="Hampers, Flowers, Trousseau trays: group the shop the way customers look for it." action={add} />}
          columns={[
            { header: "Category", kind: "name", cell: (c) => c.name },
            { header: "Description", secondary: true, cell: (c) => c.blurb ?? "—" },
            { header: "Products", kind: "mono", cell: (c) => c.products },
            { header: "Shop", cell: (c) => <Badge variant={c.active ? "default" : "outline"}>{c.active ? "Live" : "Hidden"}</Badge> },
            {
              header: "",
              cell: (c) =>
                data.canUpdate ? (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>
                    Edit
                  </Button>
                ) : null,
            },
          ]}
        />
      </Panel>
      {editing ? <CategoryDialog category={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
