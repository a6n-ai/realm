/**
 * One-off, idempotent seed: creates Xplorers' first admin so email/password
 * login works. Forces a first-login password reset (passwordSet: false).
 *
 * Run from apps/xplorers, against the local D1:
 *   SEED_ADMIN_EMAIL=hello@xplorers.life SEED_ADMIN_PASSWORD=<temp-password> pnpm exec tsx db/seed-admin.ts
 */
import { eq } from "drizzle-orm";
import { makePublicId } from "@foundry/database";
import { hashPassword } from "@foundry/auth";
import { db } from "./d1/client";
import { account, app, users } from "./d1/schema";
import { runLocal } from "./d1/local";

const APP_ID = "aps_default";

async function main() {
  const email = process.env.SEED_ADMIN_EMAIL ?? "hello@xplorers.life";
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) throw new Error("SEED_ADMIN_PASSWORD is required (never hardcode a password)");

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    console.log(`admin already exists: ${email}`);
    return;
  }

  const userId = makePublicId("usr")();
  await db.batch([
    db.insert(app).values({ id: APP_ID, appId: APP_ID, timezone: "Asia/Singapore", currency: "CAD" }).onConflictDoNothing(),
    db.insert(users).values({
      id: userId,
      name: "Admin",
      email,
      emailVerified: true,
      role: "admin",
      passwordSet: false,
      platformRole: "super_admin",
    }),
    db.insert(account).values({ accountId: userId, providerId: "credential", userId, password: await hashPassword(password) }),
  ]);

  console.log(`admin created: ${email}`);
}

runLocal(main);
