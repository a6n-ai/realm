import { and, eq, inArray } from "drizzle-orm";
import { users } from "@/db/schema";
import { STAFF_ROLES } from "@/lib/roles";

export const activeStaffWhere = () =>
  and(inArray(users.role, STAFF_ROLES), eq(users.isSystem, false), eq(users.status, "active"));
