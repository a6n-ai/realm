import { UtensilsCrossedIcon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import { CatalogDirectory } from "./catalog-directory";

export { catalogGroups } from "./catalog-groups";

export function CatalogIndexView() {
  return (
    <PageShell>
      <PageHeader icon={UtensilsCrossedIcon} title="Catalog" />
      <CatalogDirectory />
    </PageShell>
  );
}
