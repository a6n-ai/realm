import { statement } from "./permissions";

/**
 * What staff of a client other than the default one may do: only what is kept per client. Everything else (catalog,
 * settings, customers, money) is one data set for the whole app, so a change there changes it for every client.
 * Add a permission once every page and action behind it filters by client.
 */
const PER_CLIENT: Record<string, readonly string[]> = {
  organization: statement.organization,
  member: statement.member,
  invitation: statement.invitation,
  ac: statement.ac,
  staff: statement.staff,
  delivery: ["manage"],
  order: ["read"],
};

export function isPerClient(perms: Record<string, string[]>): boolean {
  return Object.entries(perms).every(
    ([resource, actions]) => Object.hasOwn(PER_CLIENT, resource) && actions.every((a) => PER_CLIENT[resource]!.includes(a)),
  );
}
