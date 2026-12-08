import { buildTables } from "@foundry/database/factory";
import { tables } from "./tables";

export const {
  users,
  organizations,
  members,
  invitations,
  teams,
  teamMembers,
  organizationRoles,
  sessions,
  accounts,
  verifications,
  rateLimits,
  invites,
  auditLog,
  kitchenSettings,
  plans,
  ingredients,
  dishes,
  recipeLines,
} = buildTables(tables, "sqlite");
