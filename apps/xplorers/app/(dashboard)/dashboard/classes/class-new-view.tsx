import { ShapesIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import type { newClassPageData } from "@/lib/studio/classes.page-data";
import { ClassForm } from "./class-form";

export function ClassNewView({ defaultPrices }: Awaited<ReturnType<typeof newClassPageData>>) {
  return (
    <PageShell>
      <PageHeader
        icon={ShapesIcon}
        title="New class"
        subtitle="The offering families will book. Publish when it should appear on What’s on, then schedule days from Sessions."
      />
      <SectionCard title="Class">
        <ClassForm defaultPrices={defaultPrices} />
      </SectionCard>
    </PageShell>
  );
}
