import { createHash } from "node:crypto";
import { cloneRow, type Sql } from "./db";
import { customerCreds, type Creds } from "./auth";

export { throwawayDb } from "./db";
import { throwawayDb } from "./db";

/** A new account with the seeded customer's password, and nothing else of theirs. */
export async function copyOfCustomer(sql: Sql, tag: string): Promise<{ id: string; creds: Creds }> {
  const creds = { email: `${tag}@tiffingrab.ca`, password: customerCreds().password };
  const [src] = await sql`select * from users where email = ${customerCreds().email}`;
  const user = await cloneRow(sql, "users", src!, { id: tag, email: creds.email, phone: null, username: null, display_username: null, referral_code: null, stripe_customer_id: null });
  await sql`insert into account (id, account_id, provider_id, user_id, password, created_at)
    select ${tag}, ${String(user.id)}, 'credential', ${user.id}, a.password, ${Date.now()}
    from account a join users u on u.id = a.user_id where u.email = ${customerCreds().email} and a.provider_id = 'credential'`;
  return { id: String(user!.id), creds };
}

/** The seed admin's client. */
export async function adminOrganization(sql: Sql) {
  const [row] = await sql`select m.organization_id, m.user_id from member m join users u on u.id = m.user_id
    where u.email = 'info@foodmonks.ca' order by m.organization_id limit 1`;
  return row as { organization_id: string; user_id: string };
}

/** A staff account holding only the plain member role: no notification permission. */
export async function plainStaff() {
  const sql = throwawayDb();
  try {
    const { id, creds } = await copyOfCustomer(sql, `e2e_staff_${Date.now()}`);
    const { organization_id } = await adminOrganization(sql);
    await sql`insert into member (id, organization_id, user_id, role, created_at) values (${`mbr_${id}`}, ${organization_id}, ${id}, 'member', ${Date.now()})`;
    return creds;
  } finally {
    await sql.end();
  }
}

/** The code the app just mailed. Only its hash is stored, and six digits are quick to try. */
export async function mailedCode(email: string) {
  const sql = throwawayDb();
  const [row] = await sql`select value from verification where identifier = ${`sign-in-otp-${email}`} order by created_at desc limit 1`.finally(() => sql.end());
  const stored = (row?.value as string | undefined)?.split(":")[0];
  for (let n = 0; n < 1_000_000; n++) {
    const code = String(n).padStart(6, "0");
    if (createHash("sha256").update(code).digest("base64url") === stored) return code;
  }
  throw new Error("no six-digit code matches the stored hash");
}
