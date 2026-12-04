import type { ReactNode } from "react";
import { UtensilsCrossedIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { CatalogTabs } from "./catalog-tabs";

export function DishesView(tabs: { dishes: ReactNode; addons: ReactNode; categories: ReactNode }) {
  return (
    <PageShell>
      <PageHeader icon={UtensilsCrossedIcon} title="Dishes & Categories" />
      <SectionCard title="Entries">
        <CatalogTabs {...tabs} />
      </SectionCard>
    </PageShell>
  );
}
