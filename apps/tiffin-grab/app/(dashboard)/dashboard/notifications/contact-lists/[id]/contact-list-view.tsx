import type { Bound } from "@/lib/runtime/bound";
import { UserPlusIcon, UsersIcon } from "lucide-react";
import { BackButton, SectionCard, StatCard } from "@foundry/design-system";
import { ContactListAddMember } from "@relay/engine/ui/contact-list-add-member";
import { ContactListDeleteButton } from "@relay/engine/ui/contact-list-delete-button";
import { formatConsentDate } from "@relay/engine/ui/date";
import { CONSENT_LABEL } from "@/lib/notifications/consent-labels";
import type { contactListPageData } from "@/lib/notifications/contact-lists.page-data.d1";
import { ConvertibleMemberRow } from "../convertible-member-row";

export function ContactListView({ publicId, list, members, timeZone }: NonNullable<Awaited<ReturnType<Bound<typeof contactListPageData>>>>) {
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
        {members.length === 0 ? (
          <div className="grid place-items-center gap-3 rounded-lg border py-12 text-center">
            <span className="grid size-12 place-items-center rounded-xl bg-muted text-muted-foreground">
              <UserPlusIcon className="size-6" />
            </span>
            <p className="max-w-sm text-muted-foreground">No contacts yet.</p>
          </div>
        ) : (
          <ul className="divide-y overflow-hidden rounded-lg border">
            {members.map((m) => (
              <ConvertibleMemberRow
                key={m.publicId}
                listPublicId={publicId}
                member={m}
              />
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
