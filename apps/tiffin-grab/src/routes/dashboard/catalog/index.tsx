import { createFileRoute } from "@tanstack/react-router";
import Loading from "@/app/(dashboard)/dashboard/catalog/(index)/loading";
import { CatalogIndexView } from "@/app/(dashboard)/dashboard/catalog/catalog-index-view";
import { loadCatalogIndex } from "../../../lib/catalog.fns";

export const Route = createFileRoute("/dashboard/catalog/")({
  loader: () => loadCatalogIndex(),
  pendingComponent: Loading,
  component: CatalogIndexView,
});
