import type { catalogResourcePageData } from "@/lib/catalog/catalog.page-data";
import { catalogFacets } from "@/lib/catalog/catalog-facets";
import { RESOURCES } from "@/lib/catalog/resource-config";
import { ResourceEditor } from "./[resource]/resource-editor";

export function CatalogList(data: NonNullable<Awaited<ReturnType<typeof catalogResourcePageData>>>) {
  return <ResourceEditor key={data.resource} {...data} spec={catalogFacets(RESOURCES[data.resource]!, data.dynamicOptions)} />;
}
