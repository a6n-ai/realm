import type { RoleValue } from "@foundry/commons";
import { roleCan } from "@/lib/auth/guards";

export function dashboardHomePageData(role: RoleValue) {
  return {
    canStudio: roleCan(role, { studioSession: ["read"] } as never),
    canUsers: roleCan(role, { user: ["list"] }),
  };
}
