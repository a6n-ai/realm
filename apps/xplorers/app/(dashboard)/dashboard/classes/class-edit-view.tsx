import Link from "next/link";
import { CalendarPlusIcon, ShapesIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import type { editClassPageData } from "@/lib/studio/classes.page-data";
import { SessionsTable } from "../sessions/sessions-table";
import { ClassForm } from "./class-form";
import { ClassRowActions } from "./class-row-actions";

export function ClassEditView({ publicId, title, published, canWrite, canCreate, defaultPrices, values, sessions }: Awaited<ReturnType<typeof editClassPageData>>) {
  return (
    <PageShell>
      <PageHeader
        icon={ShapesIcon}
        title={title}
        subtitle="Edit the offering. Sessions stay history when they end — schedule another day instead of adding dates here."
        actions={canWrite ? <ClassRowActions publicId={publicId} published={published} canWrite={canWrite} showEdit={false} /> : null}
      />
      <SectionCard title="Class">
        <ClassForm publicId={publicId} defaultPrices={defaultPrices} readOnly={!canWrite} values={values} />
      </SectionCard>
      <SectionCard
        title="Sessions"
        action={
          canCreate ? (
            <Button size="sm" render={<Link href={`/dashboard/sessions/new?class=${publicId}`} />}>
              <CalendarPlusIcon />
              Schedule session
            </Button>
          ) : null
        }
      >
        <SessionsTable {...sessions} canWrite={canWrite} hideClass />
      </SectionCard>
    </PageShell>
  );
}
