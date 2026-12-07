// Pure: no Node or Workers imports, so the vitest workers pool can load it.
import { nanoid } from "nanoid";

// `wrangler d1 execute` takes no bound parameters, so values are quoted here.
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const id = (prefix: string) => quote(`${prefix}_${nanoid()}`);

export function seedSql(input: { orgName: string; email: string; name: string; now: number }): string[] {
  const email = quote(input.email.trim().toLowerCase());
  const now = Math.trunc(input.now);
  return [
    `INSERT OR IGNORE INTO organizations (id, name, slug, created_at) VALUES (${id("org")}, ${quote(input.orgName.trim())}, 'gharka', ${now})`,
    // Like an invite: an active account is left untouched, a removed one is reactivated and must set a password again.
    `INSERT INTO users (id, name, email, status, password_set, email_verified, created_at, updated_at)
      VALUES (${id("usr")}, ${quote(input.name.trim())}, ${email}, 'active', 0, 0, ${now}, ${now})
      ON CONFLICT(email) DO UPDATE SET name = excluded.name, status = 'active', password_set = 0, updated_at = ${now}
      WHERE users.status = 'removed'`,
    `INSERT INTO members (id, organization_id, user_id, role, created_at)
      SELECT ${id("mem")}, o.id, u.id, 'owner', ${now} FROM organizations o, users u
      WHERE o.slug = 'gharka' AND u.email = ${email}
      ON CONFLICT(organization_id, user_id) DO UPDATE SET role = 'owner'`,
  ];
}
