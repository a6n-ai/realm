import { makePublicId } from "@foundry/database";
import { hashPassword } from "@foundry/auth";
import { Role } from "@foundry/commons";
import { db } from "../db/d1/client";
import { runLocal } from "../db/d1/local";
import { account, app, member, organization, users } from "../db/d1/schema";

// Seeds a freshly migrated, throwaway local D1: the app row, the brand org, one admin and one family.
// Passwords come from the environment (the config makes them up per run); nothing is written down.
async function main() {
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  const familyPassword = process.env.E2E_FAMILY_PASSWORD;
  if (!adminPassword || !familyPassword) throw new Error("E2E_ADMIN_PASSWORD and E2E_FAMILY_PASSWORD are required");

  await db.insert(app).values({ id: "aps_default", appId: "aps_default", timezone: "Asia/Singapore", currency: "CAD" });
  const [org] = await db
    .insert(organization)
    .values({ name: "Xplorers", clientCode: "XP", parentOrganizationId: null, isDefaultLocation: true, timezone: "Asia/Singapore", currency: "CAD" })
    .returning({ id: organization.id });
  if (!org) throw new Error("org insert returned no row");

  const person = async (email: string, name: string, role: (typeof Role)[keyof typeof Role], password: string) => {
    const id = makePublicId("usr")();
    await db.batch([
      db.insert(users).values({ id, name, email, emailVerified: true, role, passwordSet: true }),
      db.insert(account).values({ accountId: id, providerId: "credential", userId: id, password: await hashPassword(password) }),
    ]);
    return id;
  };

  const adminId = await person("admin@e2e.test", "E2E Admin", Role.ADMIN, adminPassword);
  await person("family@e2e.test", "E2E Family", Role.USER, familyPassword);
  await db.insert(member).values({ organizationId: org.id, userId: adminId, role: "admin" });
  console.log("e2e seed done");
}

runLocal(main);
