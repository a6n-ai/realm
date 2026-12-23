import { createFileRoute } from "@tanstack/react-router";
import { BackButton } from "@foundry/design-system";
import { TemplateEditor } from "@relay/engine/ui/template-editor";
import Loading from "@/app/(dashboard)/dashboard/notifications/templates/[event]/loading";
import { TemplateHeading } from "@/app/(dashboard)/dashboard/notifications/templates/[event]/template-heading";
import { SectionCard } from "@/components/ds";
import { loadTemplate } from "../../../../lib/notifications.fns";

export const Route = createFileRoute("/dashboard/notifications/templates/$event")({
  loader: ({ params }) => loadTemplate({ data: params.event }),
  pendingComponent: Loading,
  component: function TemplatePage() {
    const data = Route.useLoaderData();
    return (
      <div className="space-y-6">
        <BackButton href="/dashboard/notifications/templates" label="All templates" />
        <TemplateHeading event={data.event} />
        <SectionCard title="Template content">
          <TemplateEditor key={data.event} {...data} />
        </SectionCard>
      </div>
    );
  },
});
