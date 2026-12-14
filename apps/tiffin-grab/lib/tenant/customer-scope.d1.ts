import { NotFoundError } from "@foundry/commons";
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import { noVisibleOrgs, type Visible } from "./org-scope";

/** A customer staff may act on: one with an order, or a membership, in a visible organization. `userId` is a SQL expression for the user's id. */
export function customerVisible(userId: SQL | string, visible: Visible): SQL {
  if (visible === "all") return sql`1 = 1`;
  if (noVisibleOrgs(visible)) return sql`1 = 0`;
  const orgs = sql`select value from json_each(${JSON.stringify(visible)})`;
  return sql`(exists (select 1 from orders vo where vo.user_id = ${userId} and vo.organization_id in (${orgs})) or exists (select 1 from member vm where vm.user_id = ${userId} and vm.organization_id in (${orgs})))`;
}

/** Fails closed: a customer outside `visible` reads as not found. */
export async function assertCustomerVisible(db: Db, customerId: string, visible: Visible): Promise<void> {
  const [row] = await db.all<{ ok: number }>(sql`select 1 as ok from users u where u.id = ${customerId} and ${customerVisible(sql`u.id`, visible)}`);
  if (!row) throw new NotFoundError("Customer not found");
}
