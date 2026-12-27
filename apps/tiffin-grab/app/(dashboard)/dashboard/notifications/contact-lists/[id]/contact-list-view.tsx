import type { Bound } from "@/lib/runtime/bound";
import { UserPlusIcon, UsersIcon } from "lucide-react";
import { BackButton, SectionCard, StatCard, type FacetDef } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { ContactListAddMember } from "@relay/engine/ui/contact-list-add-member";
import { ContactListDeleteButton } from "@relay/engine/ui/contact-list-delete-button";
import { formatConsentDate } from "@relay/engine/ui/date";
import { CONSENT_LABEL } from "@/lib/notifications/consent-labels";
import type { contactListPageData } from "@/lib/notifications/contact-lists.page-data.d1";
import { ListSearchFilters } from "@/components/filters/reui-facet-filters";
import Link from "@/lib/web/link";
import { ConvertibleMemberRow } from "../convertible-member-row";

const SEARCH: FacetDef[] = [{ kind: "search", fields: ["name"] }];

export function ContactListView({ publicId, list, members, nextCursor, q, paged, timeZone }: NonNullable<Awaited<ReturnType<Bound<typeof contactListPageData>>>>) {
  return (
    <div className="space-y-6">
      <BackButton href="/dashboard/notifications/contact-lists" label="All lists" />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-balance">{list.name}</h1>
          <p className="text-sm text-muted-foreground">
            {CONSENT_LABEL[list.consentSource] ?? list.consentSource} ·{" "}
            {formatConsentDate(Number(list.consentAt), timeZone)}
            {list.consentNote ? ` · ${list.consentNote}` : ""}
          </p>
        </div>
        <ContactListDeleteButton publicId={publicId} name={list.name} onDeleted="back" />
      </div>

      <StatCard label="Contacts" value={list.memberCount} icon={UsersIcon} />

      <SectionCard title="Add a contact" subtitle="For a handful of people — no spreadsheet needed.">
        <ContactListAddMember listPublicId={publicId} />
      </SectionCard>

      <SectionCard title="Contacts" subtitle="Convert a contact into a full customer account.">
        <div className="flex flex-col gap-4">
          <ListSearchFilters spec={SEARCH} placeholder="Search by name, email or phone…" shortPlaceholder="Search…" dateControl="external" />
          {members.length === 0 ? (
            <div className="grid place-items-center gap-3 rounded-lg border py-12 text-center">
              <span className="grid size-12 place-items-center rounded-xl bg-muted text-muted-foreground">
                <UserPlusIcon className="size-6" />
              </span>
              <p className="max-w-sm text-muted-foreground">{q ? "No contacts match your search." : "No contacts yet."}</p>
            </div>
          ) : (
            <ul className="divide-y overflow-hidden rounded-lg border">
              {members.map((m) => (
                <ConvertibleMemberRow key={m.publicId} listPublicId={publicId} member={m} />
              ))}
            </ul>
          )}
          {paged || nextCursor ? (
            <nav aria-label="Contact pages" className="flex justify-end gap-2">
              {paged ? <Button variant="outline" render={<Link href={pageHref(publicId, q)} />}>First page</Button> : null}
              {nextCursor ? <Button variant="outline" render={<Link href={pageHref(publicId, q, nextCursor)} />}>Next page</Button> : null}
            </nav>
          ) : null}
        </div>
      </SectionCard>
    </div>
  );
}

function pageHref(id: string, q: string, after?: string) {
  const search = new URLSearchParams({ ...(q ? { q } : {}), ...(after ? { after } : {}) }).toString();
  return `/dashboard/notifications/contact-lists/${encodeURIComponent(id)}${search ? `?${search}` : ""}`;
}
