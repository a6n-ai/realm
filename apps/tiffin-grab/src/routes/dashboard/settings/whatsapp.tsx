import { createFileRoute } from "@tanstack/react-router";
import { MessageCircleIcon } from "lucide-react";
import { SitePicker } from "@/app/(dashboard)/dashboard/settings/_components/site-picker";
import Loading, { whatsAppSubtitle } from "@/app/(dashboard)/dashboard/settings/whatsapp/loading";
import { ServiceSection } from "@/app/(dashboard)/dashboard/settings/whatsapp/service-form";
import { WhatsAppForm } from "@/app/(dashboard)/dashboard/settings/whatsapp/whatsapp-form";
import { PageHeader, SectionCard } from "@/components/ds";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { parseSite } from "@/lib/brand";
import { loadWhatsApp } from "../../../lib/whatsapp.fns";

export const Route = createFileRoute("/dashboard/settings/whatsapp")({
  validateSearch: (search: Record<string, unknown>): Record<string, string> => search as Record<string, string>,
  loaderDeps: ({ search }) => ({ site: search.site }),
  loader: ({ deps }) => loadWhatsApp({ data: deps.site }),
  pendingComponent: Pending,
  component: WhatsApp,
});

function Pending() {
  return <Loading site={parseSite(Route.useSearch().site)} />;
}

function WhatsApp() {
  const s = Route.useLoaderData();
  return (
    <div className="grid gap-6">
      <PageHeader icon={MessageCircleIcon} title="WhatsApp" subtitle={whatsAppSubtitle(s.site)} />
      <SitePicker site={s.site} href="/dashboard/settings/whatsapp" />
      {!s.installed ? (
        <Alert variant="warning">
          <AlertDescription>WhatsApp is not installed, so the chat button stays hidden{s.service ? " and customer self-service stays off" : ""}. Install it from Settings → Integrations.</AlertDescription>
        </Alert>
      ) : null}
      <SectionCard title="Chat button" subtitle="Changes show on the public site within a minute. The /wa link works even with the button off.">
        <WhatsAppForm key={s.site} site={s.site} showButton={s.showButton} number={s.e164} greeting={s.greeting} link={s.link} />
      </SectionCard>
      {s.service ? <ServiceSection service={s.service} installed={s.installed} chatNumber={s.e164} /> : null}
    </div>
  );
}
