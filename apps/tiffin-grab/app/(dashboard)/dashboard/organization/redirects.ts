const PEOPLE = "/dashboard/organization/people";

export const personHref = (memberId: string) => `${PEOPLE}/${encodeURIComponent(memberId)}`;

/** The invites filter moved to People as ?invite=, since ?status= filters people there. */
export const invitesTarget = (search: Record<string, string | undefined>) => (search.status ? `${PEOPLE}?invite=${encodeURIComponent(search.status)}` : PEOPLE);

export function membersTarget(search: Record<string, string | undefined>) {
  const query = new URLSearchParams(Object.entries(search).filter((e): e is [string, string] => e[1] !== undefined)).toString();
  return query ? `${PEOPLE}?${query}` : PEOPLE;
}
