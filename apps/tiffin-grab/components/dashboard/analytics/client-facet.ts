import type { FacetDef } from "@/components/ds";

/** No selection means every client the viewer can see. */
export function clientFacets(orgs: { value: string; label: string }[]): FacetDef[] {
  return orgs.length >= 2 ? [{ kind: "multi", field: "org", label: "Client", options: orgs }] : [];
}
