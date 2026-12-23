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
  leadSources,
  enquiries,
  enquiryActivity,
  categories,
  products,
} = buildTables(tables, "sqlite");
