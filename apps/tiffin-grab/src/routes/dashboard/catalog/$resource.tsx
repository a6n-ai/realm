import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/catalog/[resource]/loading";
import { CatalogList } from "@/app/(dashboard)/dashboard/catalog/catalog-list";
import { CatalogResourceChrome } from "@/app/(dashboard)/dashboard/catalog/catalog-resource-chrome";
import { loadCatalogResource } from "../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/$resource")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ query: search }),
  loader: ({ params, deps }) => loadCatalogResource({ data: { resource: params.resource, search: deps.query } }),
  pendingComponent: Loading,
  component: function CatalogResourcePage() {
    const data = Route.useLoaderData();
    return <CatalogResourceChrome resource={data.resource} list={<CatalogList {...data} />} />;
  },
});
