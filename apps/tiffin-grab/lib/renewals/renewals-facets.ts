import type { FacetDef } from "@foundry/design-system";
import { UNASSIGNED_OWNER } from "@/lib/list/presets";
import { ENDED_DAYS, ENDING_DAYS, RENEWAL_STATUSES, RENEWED_DAYS, statusLabel, type RenewalsFilter } from "./filters";

/** The standard facet bar under the top date range: Ending / Ended windows, Status, Owner and search. */
export function renewalFacets(f: RenewalsFilter, ownerOptions: { value: string; label: string }[], canFinance: boolean): FacetDef[] {
  if (f.tab === "customers") {
    return [
      { kind: "select", field: "renewed", label: "Renewed in last", options: RENEWED_DAYS.map((d) => ({ value: String(d), label: `${d} days` })) },
      { kind: "search", fields: ["name", "phone", "email"] },
    ];
  }
  const trial = f.type === "trial";
  return [
    { kind: "select", field: "ending", label: "Ending within", options: ENDING_DAYS.map((d) => ({ value: String(d), label: d === 0 ? "Today" : `${d} ${d === 1 ? "day" : "days"}` })) },
    { kind: "select", field: "ended", label: "Ended in last", options: ENDED_DAYS.map((d) => ({ value: String(d), label: `${d} days` })) },
    { kind: "pills", field: "status", label: "Status", options: RENEWAL_STATUSES.filter((s) => canFinance || s !== "unpaid").map((s) => ({ value: s, label: statusLabel(s, trial) })) },
    ...(ownerOptions.length
      ? [{ kind: "select" as const, field: "owner", label: "Owner", options: [{ value: UNASSIGNED_OWNER, label: "Unassigned" }, ...ownerOptions] }]
      : []),
    { kind: "search", fields: ["fullName", "deploymentId", "phone"] },
  ];
}
