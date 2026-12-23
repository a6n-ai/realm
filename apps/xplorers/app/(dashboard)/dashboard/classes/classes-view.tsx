import Link from "next/link";
import { ShapesIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import type { classesPageData } from "@/lib/studio/classes.page-data";
import { ClassesTable } from "./classes-table";

export function ClassesView({ canCreate, ...table }: Awaited<ReturnType<typeof classesPageData>>) {
  return (
    <PageShell>
      <PageHeader
        icon={ShapesIcon}
        title="Classes"
        subtitle="The catalog. Name, clock, photos, capacity. Schedule days from Sessions."
        actions={canCreate ? <Button size="sm" render={<Link href="/dashboard/classes/new" />}>New class</Button> : null}
      />
      <SectionCard title="All classes">
        <ClassesTable {...table} />
      </SectionCard>
    </PageShell>
  );
}
