import type { FacetDef } from "@/components/ds";

/** No selection means every franchise the viewer can see. */
export function franchiseFacets(orgs: { value: string; label: string }[]): FacetDef[] {
  return orgs.length >= 2 ? [{ kind: "multi", field: "org", label: "Franchise", options: orgs }] : [];
}
