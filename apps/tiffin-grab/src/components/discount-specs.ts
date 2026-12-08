import type { FacetDef } from "@/components/ds";
import { ALL_KINDS, CREATABLE_KINDS, KIND_LABELS } from "@/lib/coupons/kind-labels";

// The Next pages' filter bars, needed on both sides: the loader reads the paging from them, the route draws them.
export const COUPONS_SPEC: FacetDef[] = [
  { kind: "select", field: "kind", label: "Kind", options: CREATABLE_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] })) },
  { kind: "select", field: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "live", label: "Live" }, { value: "disabled", label: "Disabled" }] },
  { kind: "select", field: "auto", label: "Auto-apply", options: [{ value: "1", label: "Auto-apply" }] },
  { kind: "select", field: "expiring", label: "Expiring", options: [{ value: "1", label: "Within 7 days" }] },
  { kind: "search", fields: ["code", "name"] },
];

export const KINDS_SPEC: FacetDef[] = [
  { kind: "select", field: "status", label: "Status", options: [{ value: "on", label: "Enabled" }, { value: "off", label: "Disabled" }] },
  { kind: "search", fields: ["kind"] },
];

export const DISCOUNT_LOGS_SPEC: FacetDef[] = [
  { kind: "select", field: "kind", label: "Kind", options: ALL_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] })) },
  { kind: "search", fields: ["coupon", "user", "redeemedBy", "order"] },
];

export const REP_SPEC: FacetDef[] = [
  { kind: "select", field: "role", label: "Role", options: [{ value: "admin", label: "Admin" }, { value: "member", label: "Member" }] },
  { kind: "select", field: "allowed", label: "Allowed", options: [{ value: "yes", label: "Allowed" }, { value: "no", label: "Switched off" }] },
  { kind: "search", fields: ["name", "email"] },
];

export const STAFF_CODE_TYPES = [
  { value: "rep_code", label: "Staff code" },
  { value: "rep_daily", label: "Daily coupon" },
];

export const staffCodesSpec = (issuers: { value: string; label: string }[]): FacetDef[] => [
  { kind: "select", field: "type", label: "Type", options: STAFF_CODE_TYPES },
  {
    kind: "select",
    field: "status",
    label: "Status",
    options: [
      { value: "unused", label: "Open" },
      { value: "used", label: "Used up" },
      { value: "expired", label: "Expired" },
      { value: "revoked", label: "Revoked" },
    ],
  },
  { kind: "select", field: "issuer", label: "Issued by", options: issuers },
  { kind: "search", fields: ["code", "issuer", "customer", "order"] },
];
