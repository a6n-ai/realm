import type { FacetDef } from "@/components/ds";
import { LOST_REASON_LABELS } from "@/lib/inquiries/lost-reason.d1";
import { SUB_STATUSES, SUB_STATUS_META } from "@/lib/inquiries/status";
import { ALL_OWNERS, ME } from "@/lib/list/presets";

type Option = { value: string; label: string };
type SpecOptions = { owners: Option[]; sources: Option[]; subsources: (Option & { parent?: string })[]; zones: Option[] };

// "none" is New (sub_status is null); the resolver maps it to `is null`.
const SUB_STATUS_FACET_OPTIONS = [
  { value: "none", label: "New" },
  ...SUB_STATUSES.map((s) => ({ value: s, label: SUB_STATUS_META[s].label })),
];

// No database here: parseFilterState (server) and FacetFilters (client) share this spec. The "search" facet is rendered
// by the nav-bar search.
export function inquirySpec({ owners, sources, subsources, zones }: SpecOptions): FacetDef[] {
  return [
    { kind: "pills", field: "subStatus", label: "Status", options: SUB_STATUS_FACET_OPTIONS },
    { kind: "select", field: "owner", label: "Owner", options: [{ value: ME, label: "Me" }, { value: ALL_OWNERS, label: "All owners" }, ...owners] },
    { kind: "multi", field: "source", label: "Source", options: sources },
    { kind: "multi", field: "subsource", label: "Subsource", options: subsources, dependsOn: "source" },
    { kind: "multi", field: "zone", label: "Zone", options: zones },
    { kind: "multi", field: "lostReason", label: "Lost reason", options: Object.entries(LOST_REASON_LABELS).map(([value, label]) => ({ value, label })) },
    { kind: "dateRange", field: "createdAt", label: "Created" },
    { kind: "search", fields: ["fullName", "phone", "email"] },
  ];
}
