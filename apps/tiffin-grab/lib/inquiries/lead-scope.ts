import { eq } from "@foundry/commons/model/condition";
import { ME, resolveOwnerParam } from "@/lib/list/presets";

/** The Next leads owner scope: the signed-in user by default, everyone for "all", or one staff member's publicId. */
export function leadScope(leadOwner: string | undefined, viewer: string | undefined) {
  const owner = resolveOwnerParam(leadOwner ?? ME, viewer);
  return owner ? eq("owner", owner) : undefined;
}
