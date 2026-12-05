import { Suspense } from "react";
import { notFound } from "next/navigation";
import { BackButton } from "@foundry/design-system";
import { Skeleton } from "@foundry/ui/skeleton";
import { TemplateEditor, TemplateEditorSkeleton } from "@relay/engine/ui/template-editor";
import { SectionCard } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { isTemplateEvent, templatePageData } from "@/lib/notifications/templates.page-data";
import { TemplateHeading } from "./template-heading";

export default async function Page({ params }: { params: Promise<{ event: string }> }) {
  await requirePagePermission({ notification: ["read"] });
  return (
    <div className="space-y-6">
      <BackButton href="/dashboard/notifications/templates" label="All templates" />
      <Suspense
        fallback={
          <div className="space-y-1">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-80" />
          </div>
        }
      >
        <TemplateHeader params={params} />
      </Suspense>
      <SectionCard title="Template content">
        <Suspense fallback={<TemplateEditorSkeleton />}>
          <TemplateData params={params} />
        </Suspense>
      </SectionCard>
    </div>
  );
}

async function TemplateHeader({ params }: { params: Promise<{ event: string }> }) {
  const { event } = await params;
  if (!isTemplateEvent(event)) notFound();
  return <TemplateHeading event={event} />;
}

async function TemplateData({ params }: { params: Promise<{ event: string }> }) {
  const data = await templatePageData((await params).event);
  if (!data) notFound();
  return <TemplateEditor {...data} />;
}
