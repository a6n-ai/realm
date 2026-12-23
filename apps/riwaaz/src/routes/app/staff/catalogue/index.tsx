import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { ListSkeleton } from "@foundry/ui/admin/list-skeleton";
import { Pager } from "@foundry/ui/admin/pager";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { PackageIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { price, ProductDialog } from "../../../../components/catalogue/forms";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { listSearch } from "../../../../components/page/paging";
import { PageHeader } from "../../../../components/shell/page-header";
import { productsFn } from "../../../../lib/catalog/catalog.fns";
import { PRODUCT_PAGE, type ProductRow } from "../../../../lib/catalog/service";
import { errorText } from "../../../../lib/error-copy";

type Search = { q?: string; category?: string; page?: number };

export const Route = createFileRoute("/app/staff/catalogue/")({
  validateSearch: (s: Record<string, unknown>): Search => listSearch(s, "category"),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => productsFn({ data: { categoryId: deps.category, q: deps.q, page: deps.page ?? 1 } }),
  pendingComponent: () => (
    <>
      <PageHeader title="Catalogue" crumbs={[{ label: "Catalogue" }]} />
      <ListToolbar placeholder="Search products or occasions" />
      <ListSkeleton />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: ProductsPage,
});

function ProductsPage() {
  const data = Route.useLoaderData();
  const search = Route.useSearch();
  const [editing, setEditing] = useState<ProductRow | "new" | null>(null);
  if (!data) return <DeniedState />;
  const add =
    data.canUpdate && data.categories.length > 0 ? (
      <Button onClick={() => setEditing("new")} prefix={<PlusIcon />}>
        New product
      </Button>
    ) : null;
  return (
    <>
      <PageHeader title="Catalogue" crumbs={[{ label: "Catalogue" }]} actions={add} />
      <ListToolbar placeholder="Search products or occasions" facets={[{ key: "category", label: "Category", options: data.categories.map((c) => ({ value: c.id, label: c.name })) }]} />
      <Panel>
        <ResourceTable
          label="Products"
          rows={data.rows}
          offset={(data.page - 1) * PRODUCT_PAGE}
          rowKey={(p) => p.id}
          rowLabel={(p) => p.name}
          empty={
            search.q || search.category ? (
              "No product matches that search."
            ) : data.categories.length === 0 ? (
              <EmptyState icon={PackageIcon} title="Add a category first" description="Products live in categories, such as Hampers or Flowers. Use the Categories tab." />
            ) : (
              <EmptyState icon={PackageIcon} title="No products yet" description="Add the first hamper, bouquet or tray." action={add} />
            )
          }
          columns={[
            { header: "Product", kind: "name", cell: (p) => p.name },
            { header: "Category", secondary: true, cell: (p) => p.categoryName },
            { header: "Price", kind: "mono", cell: (p) => price(p.price) },
            { header: "Occasions", secondary: true, cell: (p) => p.occasions ?? "—" },
            { header: "Shop", cell: (p) => <Badge variant={p.active ? "default" : "outline"}>{p.active ? "Live" : "Hidden"}</Badge> },
            {
              header: "",
              cell: (p) =>
                data.canUpdate ? (
                  <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>
                    Edit
                  </Button>
                ) : null,
            },
          ]}
        />
      </Panel>
      <div className="px-4 pb-8">
        <Pager page={data.page} pages={data.pages} />
      </div>
      {editing ? <ProductDialog product={editing === "new" ? undefined : editing} categories={data.categories} defaultCategoryId={search.category} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
