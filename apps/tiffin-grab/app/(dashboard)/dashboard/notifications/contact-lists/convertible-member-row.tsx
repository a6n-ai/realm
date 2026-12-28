"use client";

import { ContactListMemberRow } from "@relay/engine/ui/contact-list-member-row";
import { unwrapAction } from "@/lib/actions/unwrap";
import type { ContactListMemberRow as ContactListMember } from "@/lib/relay/lists.d1";
import { convertContactToCustomer } from "./actions";

// The relay row expects onConvert to throw; the action returns its refusal instead.
export function ConvertibleMemberRow({ listPublicId, member }: { listPublicId: string; member: ContactListMember }) {
  const contact = member.email ?? member.phone ?? "";
  return <ContactListMemberRow listPublicId={listPublicId} member={{ ...member, unsubscribedAt: null }} onConvert={(input) => unwrapAction(convertContactToCustomer({ ...input, contact }))} />;
}
