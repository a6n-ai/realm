import { requirePagePermission } from "@/lib/auth/guards";
import { CatalogIndexView } from "../catalog-index-view";

export default async function CatalogIndexPage() {
  await requirePagePermission({ catalog: ["read"] });
  return <CatalogIndexView />;
}
