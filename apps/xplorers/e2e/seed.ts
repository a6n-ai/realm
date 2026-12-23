import { eq, sql } from "drizzle-orm";
import { hashPassword } from "@foundry/auth";
import { Role } from "@foundry/commons";
import { db } from "../db/client";
import { account, member, organization, users } from "../db/schema";
import { assertE2eDb } from "./disposable-db";

// Seeds a freshly migrated, disposable database: the app row, the brand org, one admin and one family.
// Passwords come from the environment (the config makes them up per run); nothing is written down.
async function main() {
  assertE2eDb(process.env.DATABASE_URL);
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  const familyPassword = process.env.E2E_FAMILY_PASSWORD;
  if (!adminPassword || !familyPassword) throw new Error("E2E_ADMIN_PASSWORD and E2E_FAMILY_PASSWORD are required");

  await db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO app (id, public_id, app_id, created_at, updated_at, timezone, currency)
      SELECT v.id, 'aps_default', v.id,
             (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT, (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
             'Asia/Singapore', 'CAD'
      FROM (SELECT next_id() AS id) v
      WHERE NOT EXISTS (SELECT 1 FROM app)
    `);

    // A rerun on the same database: keep the rows, give them this run's passwords.
    await tx.delete(member);
    await tx.delete(organization).where(eq(organization.clientCode, "XP"));

    const [org] = await tx
      .insert(organization)
      .values({ name: "Xplorers", clientCode: "XP", parentOrganizationId: null, isDefaultLocation: true, timezone: "Asia/Singapore", currency: "CAD" })
      .returning({ id: organization.id });
    if (!org) throw new Error("org insert returned no row");

    const person = async (email: string, name: string, role: (typeof Role)[keyof typeof Role], password: string) => {
      const hash = await hashPassword(password);
      const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      if (existing) {
        await tx.update(account).set({ password: hash }).where(eq(account.userId, existing.id));
        return existing.id;
      }
      const [row] = await tx.insert(users).values({ name, email, emailVerified: true, role, passwordSet: true }).returning({ id: users.id });
      if (!row) throw new Error("user insert returned no row");
      await tx.insert(account).values({ accountId: String(row.id), providerId: "credential", userId: row.id, password: hash });
      return row.id;
    };

    const adminId = await person("admin@e2e.test", "E2E Admin", Role.ADMIN, adminPassword);
    await person("family@e2e.test", "E2E Family", Role.USER, familyPassword);
    await tx.insert(member).values({ organizationId: org.id, userId: adminId, role: "admin" });
  });
  console.log("e2e seed done");
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
