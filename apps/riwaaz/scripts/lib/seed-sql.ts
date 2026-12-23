// Pure: no Node or Workers imports, so the vitest workers pool can load it.
const nanoid = () => crypto.randomUUID().replaceAll("-", "");

// `wrangler d1 execute` takes no bound parameters, so values are quoted here.
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const id = (prefix: string) => quote(`${prefix}_${nanoid()}`);

// Accounts the owner seed may take over: removed, or never verified and in no organisation.
const takeover = (email: string) =>
  `SELECT u.id FROM users u WHERE u.email = ${email} AND (u.status = 'removed' OR (u.email_verified = 0 AND NOT EXISTS (SELECT 1 FROM members m WHERE m.user_id = u.id)))`;

export function seedSql(input: { orgName: string; email: string; name: string; now: number }): string[] {
  const email = quote(input.email.trim().toLowerCase());
  const now = Math.trunc(input.now);
  return [
    `INSERT OR IGNORE INTO organizations (id, name, slug, created_at) VALUES (${id("org")}, ${quote(input.orgName.trim())}, 'riwaaz', ${now})`,
    // Like an invite: a removed account, or a non-member who never proved the email, is taken over, so whatever
    // sessions and password the earlier holder set go first (read while status and email_verified are still unchanged).
    `DELETE FROM sessions WHERE user_id IN (${takeover(email)})`,
    `DELETE FROM accounts WHERE provider_id = 'credential' AND user_id IN (${takeover(email)})`,
    `INSERT INTO users (id, name, email, status, password_set, email_verified, created_at, updated_at)
      VALUES (${id("usr")}, ${quote(input.name.trim())}, ${email}, 'active', 0, 0, ${now}, ${now})
      ON CONFLICT(email) DO UPDATE SET name = excluded.name,
        status = CASE WHEN users.status = 'removed' THEN 'active' ELSE users.status END,
        password_set = 0,
        updated_at = ${now}
      WHERE users.status = 'removed'
        OR (users.email_verified = 0 AND NOT EXISTS (SELECT 1 FROM members WHERE user_id = users.id))`,
    `INSERT INTO members (id, organization_id, user_id, role, created_at)
      SELECT ${id("mem")}, o.id, u.id, 'owner', ${now} FROM organizations o, users u
      WHERE o.slug = 'riwaaz' AND u.email = ${email}
      ON CONFLICT(organization_id, user_id) DO UPDATE SET role = 'owner'`,
  ];
}
