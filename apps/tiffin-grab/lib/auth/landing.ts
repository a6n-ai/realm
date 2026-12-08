import type { RoleValue } from "@foundry/commons";
import { isStaffRole } from "@/lib/roles";

export function roleLanding(role: RoleValue): string {
  return isStaffRole(role) ? "/dashboard" : "/me";
}
