import { eventLabel } from "@relay/engine/ui/template-status";

export function TemplateHeading({ event }: { event: string }) {
  return (
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold text-balance">{eventLabel(event)}</h1>
      <p className="text-sm text-muted-foreground">Email + in-app templates for this event, per locale.</p>
    </div>
  );
}
