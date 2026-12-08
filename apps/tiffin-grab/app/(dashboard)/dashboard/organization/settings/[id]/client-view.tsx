import { BackButton, SectionCard, UserAvatar } from "@/components/ds";
import { Badge } from "@/components/reui/badge";
import type { clientPageData } from "@/lib/services/organization.page-data";
import { ClientDetailForm } from "./client-detail-form";
import { StaffSection } from "./staff-section";

export function ClientView({ id, organization, isBrand, parentName, cities, staff, roleOptions, selfUserId }: NonNullable<Awaited<ReturnType<typeof clientPageData>>>) {
  return (
    <>
      <BackButton href="/dashboard/organization/settings" label="Clients" className="self-start" />

      <header className="flex min-w-0 items-center gap-3">
        <UserAvatar name={organization.name} size="lg" />
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate text-xl font-semibold tracking-tight">{organization.name}</h2>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {isBrand ? (
              <Badge variant="primary-light">Brand</Badge>
            ) : (
              <>
                <Badge variant="secondary">Franchise</Badge>
                {parentName && <span className="text-muted-foreground">of {parentName}</span>}
              </>
            )}
            <span className="text-muted-foreground font-mono text-xs">{organization.clientCode}</span>
          </div>
        </div>
      </header>

      <ClientDetailForm organizationId={id} organization={organization} cities={cities} isBrand={isBrand} />

      <SectionCard title="Staff" subtitle="Staff who belong to this client, and their roles in it.">
        <StaffSection organizationId={id} rows={staff} options={roleOptions} selfUserId={selfUserId} />
      </SectionCard>
    </>
  );
}
