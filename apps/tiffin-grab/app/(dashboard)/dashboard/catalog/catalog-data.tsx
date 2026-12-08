import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { catalogResourcePageData } from "@/lib/catalog/catalog.page-data";
import { CatalogList } from "./catalog-list";

export type SearchParams = Promise<Record<string, string | undefined>>;

export async function CatalogData({ resource, searchParams }: { resource: string; searchParams: SearchParams }) {
  await requirePagePermission({ catalog: ["read"] });
  const data = await catalogResourcePageData(resource, await searchParams);
  if (!data) notFound();
  return <CatalogList {...data} />;
}
