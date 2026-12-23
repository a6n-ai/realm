import { and, inList } from "@foundry/commons/model/condition";
import { parseFilterState, type FacetDef } from "@foundry/design-system";
import { parseSort } from "@foundry/design-system/list-sort";
import { roleCan } from "@/lib/auth/guards";
import { INVITABLE_ROLES } from "@/lib/auth/permissions";
import { getSession } from "@/lib/auth/session";
import type { ListSearch } from "@/lib/list-search";
import { usersService, type UserSortColumn } from "@/lib/services/users.service";

const STAFF_ROLES = ["admin", "member"] as const;
const SPEC: FacetDef[] = [{ kind: "search", fields: ["name", "email"] }];
const USER_SORT_COLUMNS = ["name", "email", "role", "status"] as const satisfies readonly UserSortColumn[];

export async function usersPageData(sp: ListSearch) {
  const session = await getSession();
  const sort = parseSort(sp, USER_SORT_COLUMNS, { column: "name", dir: "asc" });
  const { condition, page } = parseFilterState(SPEC, sp);
  const effective = sp.role ? condition : condition ? and(condition, inList("role", [...STAFF_ROLES])) : inList("role", [...STAFF_ROLES]);
  const result = await usersService.queryUsers(effective, page, sort);
  // The invite dialog's role options go only to a viewer who can invite; the page and its list stay open to user:list holders.
  const canInvite = roleCan(session?.user?.role ?? "", { staff: ["invite"] });
  return {
    rows: result.items.map((r) => ({ publicId: r.publicId, name: r.name, email: r.email, role: r.role, status: r.status, orgNames: r.orgNames })),
    total: result.total,
    page: page.page,
    size: page.size,
    sort,
    selfPublicId: session?.user?.id,
    inviteRoles: canInvite ? INVITABLE_ROLES.map((r) => ({ value: r, label: r })) : [],
  };
}
