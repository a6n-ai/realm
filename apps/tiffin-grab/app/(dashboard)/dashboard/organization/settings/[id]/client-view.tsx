import type { Bound } from "@/lib/runtime/bound";
import { BackButton, SectionCard, UserAvatar } from "@/components/ds";
import { Badge } from "@/components/reui/badge";
import type { clientPageData } from "@/lib/services/organization.page-data.d1";
import { ClientDetailForm } from "./client-detail-form";
import { StaffSection } from "./staff-section";

export function ClientView({ id, organization, isDefault, cities, staff, roleOptions, selfUserId }: NonNullable<Awaited<ReturnType<Bound<typeof clientPageData>>>>) {
  return (
    <>
      <BackButton href="/dashboard/organization/settings" label="Clients" className="self-start" />

      <header className="flex min-w-0 items-center gap-3">
        <UserAvatar name={organization.name} size="lg" />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate text-xl font-semibold tracking-tight">{organization.name}</h2>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {isDefault && <Badge variant="primary-light">Default</Badge>}
            <span className="text-muted-foreground font-mono text-xs">{organization.clientCode}</span>
          </div>
        </div>
      </header>

      <ClientDetailForm organizationId={id} organization={organization} cities={cities} isDefault={isDefault} />

      <SectionCard title="Staff" subtitle="Staff who belong to this client, and their roles in it.">
        <StaffSection organizationId={id} rows={staff} options={roleOptions} selfUserId={selfUserId} />
      </SectionCard>
    </>
  );
}
