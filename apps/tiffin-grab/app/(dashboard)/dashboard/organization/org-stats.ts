import type { AccessRow } from "@foundry/crm";
import {
  Building2Icon,
  CheckCircle2Icon,
  ClockIcon,
  CrownIcon,
  KeyRoundIcon,
  MailIcon,
  MailCheckIcon,
  MailXIcon,
  ShieldIcon,
  StoreIcon,
  UserCheckIcon,
  UserIcon,
  UsersIcon,
  UserXIcon,
} from "lucide-react";
import type { StatCardItem } from "@/components/dashboard/stat-cards";
import type { MemberRow } from "./members/members-query";
import { isInviteExpired, type InviteRow } from "./invites/invite-status";

type Client = { memberCount: number; isBrand: boolean };

// One person can sit in several orgs; count people, not memberships.
function people<T extends { id: string }>(rows: T[]) {
  return [...new Map(rows.map((r) => [r.id, r])).values()];
}

const count = <T,>(xs: T[], f: (x: T) => boolean) => xs.filter(f).length;

const PEOPLE = "/dashboard/organization/people";
const INVITES = PEOPLE;
const CLIENTS = "/dashboard/organization/settings";

export function overviewStats(clients: Client[], members: Pick<MemberRow, "id" | "role">[], pendingInvites: number): StatCardItem[] {
  const staff = people(members);
  return [
    { label: "Clients", value: clients.length, icon: Building2Icon, hint: "brand and franchises", href: CLIENTS },
    { label: "Franchises", value: count(clients, (c) => !c.isBrand), icon: StoreIcon, hint: "shops under the brand", href: `${CLIENTS}?type=franchise` },
    { label: "Staff", value: staff.length, icon: UsersIcon, hint: "people with console access", href: PEOPLE },
    { label: "Admins", value: count(staff, (m) => m.role.split(",").some((r) => r.trim() === "admin")), icon: ShieldIcon, hint: "full access", href: `${PEOPLE}?role=admin` },
    { label: "Pending invites", value: pendingInvites, icon: MailIcon, hint: "waiting to be accepted", href: `${INVITES}?invite=pending` },
  ];
}

/** Counts from the resolved role lists (member.role comma list), so a multi-role member counts in each role it holds. */
export function memberStats(
  rows: Pick<MemberRow, "id" | "memberId" | "status" | "passwordSet">[],
  access: Pick<AccessRow, "id" | "roles">[],
  isBuiltIn: (role: string) => boolean,
): StatCardItem[] {
  const staff = people(rows);
  const rolesOf = new Map(access.map((a) => [a.id, a.roles]));
  const holds = (m: { memberId: string }, role: string) => rolesOf.get(m.memberId)?.includes(role) ?? false;
  const customs = (m: { memberId: string }) => (rolesOf.get(m.memberId) ?? []).some((r) => !isBuiltIn(r));
  return [
    { label: "Total", value: staff.length, icon: UsersIcon, hint: "people with console access", href: PEOPLE },
    { label: "Owners", value: count(staff, (m) => holds(m, "owner")), icon: CrownIcon, hint: "full access, can grant owner", href: `${PEOPLE}?role=owner` },
    { label: "Admins", value: count(staff, (m) => holds(m, "admin")), icon: ShieldIcon, hint: "full access", href: `${PEOPLE}?role=admin` },
    { label: "Custom roles", value: count(staff, customs), icon: UserIcon, hint: "hold a custom role" },
    { label: "Active", value: count(staff, (m) => m.status === "active"), icon: UserCheckIcon, hint: "can sign in", href: `${PEOPLE}?status=active` },
    { label: "No password yet", value: count(staff, (m) => !m.passwordSet), icon: KeyRoundIcon, hint: "invited, not set up", href: `${PEOPLE}?password=unset` },
  ];
}

export type InviteBucket = "pending" | "accepted" | "expired" | "canceled";

/** The five invite cards. Expired is a pending invite past its expiry; canceled includes declined. */
export function inviteBucket(r: InviteRow, now: number): InviteBucket {
  if (isInviteExpired(r.status, r.expiresAt, now)) return "expired";
  if (r.status === "accepted") return "accepted";
  if (r.status === "canceled" || r.status === "rejected") return "canceled";
  if (r.status === "pending") return "pending";
  const unreachable: never = r.status;
  return unreachable;
}

const inviteHref = (status?: InviteBucket) => (status ? `${INVITES}?invite=${status}` : INVITES);

export function inviteStats(rows: InviteRow[], now: number): StatCardItem[] {
  const n = (status: InviteBucket) => count(rows, (r) => inviteBucket(r, now) === status);
  return [
    { label: "Total", value: rows.length, icon: MailIcon, hint: "invites sent", href: inviteHref() },
    { label: "Pending", value: n("pending"), icon: ClockIcon, hint: "waiting to be accepted", href: inviteHref("pending") },
    { label: "Accepted", value: n("accepted"), icon: MailCheckIcon, hint: "joined the team", href: inviteHref("accepted") },
    { label: "Expired", value: n("expired"), icon: UserXIcon, hint: "can be resent", href: inviteHref("expired") },
    { label: "Canceled", value: n("canceled"), icon: MailXIcon, hint: "canceled or declined", href: inviteHref("canceled") },
  ];
}

export function clientStats(clients: Client[]): StatCardItem[] {
  return [
    { label: "Clients", value: clients.length, icon: Building2Icon, hint: "brand and franchises", href: CLIENTS },
    { label: "Brands", value: count(clients, (c) => c.isBrand), icon: CheckCircle2Icon, hint: "top-level clients", href: `${CLIENTS}?type=brand` },
    { label: "Franchises", value: count(clients, (c) => !c.isBrand), icon: StoreIcon, hint: "shops under a brand", href: `${CLIENTS}?type=franchise` },
    { label: "Staff seats", value: clients.reduce((n, c) => n + c.memberCount, 0), icon: UsersIcon, hint: "memberships across clients" },
    { label: "No staff", value: count(clients, (c) => c.memberCount === 0), icon: UserXIcon, hint: "clients nobody runs yet", href: `${CLIENTS}?staff=none` },
  ];
}
