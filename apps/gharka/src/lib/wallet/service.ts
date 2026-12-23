import { atomic, newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Actor } from "../auth/actor";
import { phoneNeedle } from "../customers/phone";
import { pageAt } from "../paging";
import { owedOf, recomputePaymentStatus } from "../payments/service";
import type { AdjustWalletInput, WalletListInput } from "./schemas";
import { emailStmt } from "../notify/outbox";

export const WALLET_PAGE = 25;

export type WalletBalanceRow = { customerId: string; customerName: string; phone: string | null; balanceAed: number; lastAt: number };
export type WalletEntryRow = { id: string; type: string; amountAed: number; orderId: string | null; note: string | null; actorName: string | null; createdAt: number };
export type WalletResult = { ok: true; id: string } | { ok: false; code: "not_found" | "insufficient" | "overpay" | "order_cancelled" };

const fils = (aed: number) => Math.round(aed * 100);

export function createWalletService(db: CrmDb, org: string, now: () => number = Date.now) {
  const balanceOf = (customerId: string) => sql`(SELECT coalesce(sum(amount), 0) FROM wallet_entries WHERE customer_id = ${customerId} AND organization_id = ${org})`;

  return {
    /** Customers who have ever had a wallet movement, largest balance first. */
    async list(input: WalletListInput): Promise<{ rows: WalletBalanceRow[]; page: number; pages: number; totalAed: number }> {
      const like = input.q ? `%${phoneNeedle(input.q.toLowerCase())}%` : null;
      const grouped = sql`FROM wallet_entries w JOIN customers c ON c.id = w.customer_id
        WHERE w.organization_id = ${org} ${like ? sql`AND (lower(c.name) LIKE ${like} OR c.phone LIKE ${like})` : sql``}
        GROUP BY w.customer_id
        ${input.balance === "credit" ? sql`HAVING sum(w.amount) > 0` : input.balance === "zero" ? sql`HAVING sum(w.amount) = 0` : sql``}`;
      const [[n], [t]] = await Promise.all([
        db.all<{ n: number }>(sql`SELECT count(*) AS n FROM (SELECT w.customer_id ${grouped})`),
        db.all<{ total: number }>(sql`SELECT coalesce(sum(amount), 0) AS total FROM wallet_entries WHERE organization_id = ${org}`),
      ]);
      const { page, pages, offset } = pageAt(n!.n, input.page, WALLET_PAGE);
      const rows = await db.all<{ customer_id: string; name: string; phone: string | null; balance: number; last_at: number }>(sql`
        SELECT w.customer_id, c.name, c.phone, sum(w.amount) AS balance, max(w.created_at) AS last_at ${grouped}
        ORDER BY balance DESC, last_at DESC LIMIT ${WALLET_PAGE} OFFSET ${offset}`);
      return {
        rows: rows.map((r) => ({ customerId: r.customer_id, customerName: r.name, phone: r.phone, balanceAed: r.balance / 100, lastAt: r.last_at })),
        page,
        pages,
        totalAed: (t?.total ?? 0) / 100,
      };
    },

    async forCustomer(customerId: string): Promise<{ balanceAed: number; entries: WalletEntryRow[] } | null> {
      const [c] = await db.all(sql`SELECT 1 FROM customers WHERE id = ${customerId} AND organization_id = ${org}`);
      if (!c) return null;
      const rows = await db.all<{ id: string; type: string; amount: number; order_id: string | null; note: string | null; actor_name: string | null; created_at: number }>(sql`
        SELECT w.id, w.type, w.amount, w.order_id, w.note, w.created_at, u.name AS actor_name
        FROM wallet_entries w LEFT JOIN users u ON u.id = w.created_by
        WHERE w.customer_id = ${customerId} AND w.organization_id = ${org} ORDER BY w.created_at DESC, w.rowid DESC LIMIT 100`);
      const [b] = await db.all<{ balance: number }>(sql`SELECT ${balanceOf(customerId)} AS balance`);
      return {
        balanceAed: (b?.balance ?? 0) / 100,
        entries: rows.map((r) => ({ id: r.id, type: r.type, amountAed: r.amount / 100, orderId: r.order_id, note: r.note, actorName: r.actor_name, createdAt: r.created_at })),
      };
    },

    /** Staff credit (goodwill, a refund kept as credit) or debit. A debit never takes the balance below zero. */
    async adjust(input: AdjustWalletInput, actor: Actor): Promise<WalletResult> {
      const [c] = await db.all(sql`SELECT 1 FROM customers WHERE id = ${input.customerId} AND organization_id = ${org}`);
      if (!c) return { ok: false, code: "not_found" };
      const amount = fils(input.amountAed);
      const id = newId("wal");
      const signed = input.direction === "credit" ? amount : -amount;
      // The balance check sits inside the INSERT so two debits at once cannot both pass it.
      const at = now();
      await atomic(db, () => [
        sql`INSERT INTO wallet_entries (id, created_at, created_by, organization_id, customer_id, amount, type, note)
          SELECT ${id}, ${at}, ${actor.userId}, ${org}, ${input.customerId}, ${signed}, ${input.direction}, ${input.note}
          WHERE ${balanceOf(input.customerId)} + ${signed} >= 0`,
        ...(input.direction === "credit"
          ? [emailStmt({ org, event: "wallet_credited", key: `wallet_credited:${id}`, customerId: input.customerId, at, vars: { amount },
              guard: sql`EXISTS (SELECT 1 FROM wallet_entries WHERE id = ${id})` })]
          : []),
      ]);
      const [made] = await db.all(sql`SELECT 1 FROM wallet_entries WHERE id = ${id}`);
      return made ? { ok: true, id } : { ok: false, code: "insufficient" };
    },

    /** Spend wallet credit on an order: a paid "wallet" payment and the matching debit, together or not at all. */
    async pay(orderId: string, amountAed: number, actor: Actor): Promise<WalletResult> {
      const [o] = await db.all<{ customer_id: string; status: string; owed: number }>(sql`
        SELECT o.customer_id, o.status, o.total - (SELECT coalesce(sum(amount - refunded), 0) FROM payments WHERE order_id = o.id AND status = 'paid') AS owed
        FROM orders o WHERE o.id = ${orderId} AND o.organization_id = ${org}`);
      if (!o) return { ok: false, code: "not_found" };
      if (o.status === "cancelled") return { ok: false, code: "order_cancelled" };
      const amount = fils(amountAed);
      if (amount > o.owed) return { ok: false, code: "overpay" };
      const walId = newId("wal");
      const payId = newId("pay");
      const at = now();
      await atomic(db, () => [
        sql`INSERT INTO wallet_entries (id, created_at, created_by, organization_id, customer_id, amount, type, order_id, payment_id)
          SELECT ${walId}, ${at}, ${actor.userId}, ${org}, ${o.customer_id}, ${-amount}, 'payment', ${orderId}, NULL
          WHERE ${balanceOf(o.customer_id)} >= ${amount} AND ${owedOf(orderId)} >= ${amount}`,
        sql`INSERT INTO payments (id, created_at, created_by, updated_at, updated_by, organization_id, order_id, customer_id, method, status, amount, paid_at)
          SELECT ${payId}, ${at}, ${actor.userId}, ${at}, ${actor.userId}, ${org}, ${orderId}, ${o.customer_id}, 'wallet', 'paid', ${amount}, ${at}
          WHERE EXISTS (SELECT 1 FROM wallet_entries WHERE id = ${walId})`,
        sql`UPDATE wallet_entries SET payment_id = ${payId} WHERE id = ${walId}`,
        sql`INSERT INTO order_activity (id, created_at, created_by, organization_id, order_id, type, data)
          SELECT ${newId("oac")}, ${at}, ${actor.userId}, ${org}, ${orderId}, 'payment', ${JSON.stringify({ method: "wallet", amount })}
          WHERE EXISTS (SELECT 1 FROM wallet_entries WHERE id = ${walId})`,
        ...recomputePaymentStatus(org, orderId, at),
      ]);
      const [made] = await db.all(sql`SELECT 1 FROM payments WHERE id = ${payId}`);
      if (made) return { ok: true, id: payId };
      const [left] = await db.all<{ n: number }>(sql`SELECT ${owedOf(orderId)} AS n`);
      return { ok: false, code: left!.n < amount ? "overpay" : "insufficient" };
    },
  };
}
