import { desc, eq, sql } from "drizzle-orm";
import type { Condition } from "@foundry/commons/model/condition";
import type { Page, PageRequest } from "@foundry/commons/util/pagination";
import { BaseRepository, columnResolver, conditionToSql, pageOrder } from "@foundry/database";
import type { SortState } from "@foundry/design-system/list-sort";
import { db, type Db } from "@/db/d1/client";
import { centsToAmount } from "@/db/d1/money";
import type { Write } from "@/db/d1/atomic";
import { ledgerEntries, users } from "@/db/d1/schema";
import { SessionBaseService } from "./session-service";


type LedgerDirection = (typeof ledgerEntries.$inferSelect)["direction"];
type LedgerEntryType = (typeof ledgerEntries.$inferSelect)["type"];

export type LedgerRecordInput = {
  userId: string;
  bookingId?: string | null;
  paymentId?: string | null;
  direction: LedgerDirection;
  type: LedgerEntryType;
  amount: string;
  currency: string;
  memo?: string | null;
  providerEventId?: string | null;
};

export type LedgerListRow = {
  publicId: string;
  createdAt: number;
  direction: LedgerDirection;
  type: LedgerEntryType;
  amount: string;
  currency: string;
  memo: string | null;
  customerName: string | null;
  customerEmail: string | null;
};

export type LedgerSortColumn = "time" | "amount";
export type LedgerPageRow = LedgerListRow & { customerPublicId: string };
export type LedgerTotals = { credit: string; debit: string; net: string };

const ledgerColumns = columnResolver({
  type: ledgerEntries.type,
  direction: ledgerEntries.direction,
  createdAt: ledgerEntries.createdAt,
  name: users.name,
  email: users.email,
}, "sqlite");

class LedgerService extends SessionBaseService<typeof ledgerEntries> {
  protected sensitive = true;

  /** The ledger row as a write for the caller's batch; a provider event already recorded is skipped. */
  record(input: LedgerRecordInput): Write {
    return db
      .insert(ledgerEntries)
      .values({
      userId: input.userId,
      bookingId: input.bookingId ?? null,
      paymentId: input.paymentId ?? null,
      direction: input.direction,
      type: input.type,
      amount: input.amount,
      currency: input.currency,
      memo: input.memo ?? null,
      providerEventId: input.providerEventId ?? null,
      })
      .onConflictDoNothing();
  }

  async delete(): Promise<number> {
    throw new Error("ledger_entries is append-only");
  }

  async listRecent(limit = 50, type?: LedgerEntryType): Promise<LedgerListRow[]> {
    const rows = await db
      .select({
        publicId: ledgerEntries.publicId,
        createdAt: ledgerEntries.createdAt,
        direction: ledgerEntries.direction,
        type: ledgerEntries.type,
        amount: ledgerEntries.amount,
        currency: ledgerEntries.currency,
        memo: ledgerEntries.memo,
        customerName: users.name,
        customerEmail: users.email,
      })
      .from(ledgerEntries)
      .innerJoin(users, eq(users.id, ledgerEntries.userId))
      .where(type ? eq(ledgerEntries.type, type) : undefined)
      .orderBy(desc(ledgerEntries.createdAt))
      .limit(limit);
    return rows;
  }

  async listPage(
    condition: Condition | undefined,
    page: PageRequest,
    sort: SortState<LedgerSortColumn> = { column: "time", dir: "desc" },
  ): Promise<Page<LedgerPageRow>> {
    const where = conditionToSql(condition, ledgerColumns);
    const SORT_COL = { time: ledgerEntries.createdAt, amount: ledgerEntries.amount } as const;
    const [items, [{ count }]] = await Promise.all([
      db
        .select({
          publicId: ledgerEntries.publicId,
          createdAt: ledgerEntries.createdAt,
          direction: ledgerEntries.direction,
          type: ledgerEntries.type,
          amount: ledgerEntries.amount,
          currency: ledgerEntries.currency,
          memo: ledgerEntries.memo,
          customerName: users.name,
          customerEmail: users.email,
          customerPublicId: users.publicId,
        })
        .from(ledgerEntries)
        .innerJoin(users, eq(users.id, ledgerEntries.userId))
        .where(where)
        .orderBy(...pageOrder(sort.dir, SORT_COL[sort.column] ?? ledgerEntries.createdAt, ledgerEntries.id))
        .limit(page.size)
        .offset(page.page * page.size),
      db
        .select({ count: sql<number>`cast(count(*) as int)` })
        .from(ledgerEntries)
        .innerJoin(users, eq(users.id, ledgerEntries.userId))
        .where(where),
    ]);
    return { items, page: page.page, size: page.size, total: count };
  }

  /** In, out and net for the same filter the list uses. */
  async totals(condition: Condition | undefined): Promise<LedgerTotals> {
    const credit = sql`coalesce(sum(${ledgerEntries.amount}) filter (where ${ledgerEntries.direction} = 'credit'), 0)`;
    const debit = sql`coalesce(sum(${ledgerEntries.amount}) filter (where ${ledgerEntries.direction} = 'debit'), 0)`;
    const [row] = await db
      .select({
        credit: sql<number>`${credit}`,
        debit: sql<number>`${debit}`,
        net: sql<number>`${credit} - ${debit}`,
      })
      .from(ledgerEntries)
      .innerJoin(users, eq(users.id, ledgerEntries.userId))
      .where(conditionToSql(condition, ledgerColumns));
    return { credit: centsToAmount(row!.credit), debit: centsToAmount(row!.debit), net: centsToAmount(row!.net) };
  }
}

export const ledgerService = new LedgerService(
  new BaseRepository<typeof ledgerEntries, Db, string>(db, ledgerEntries, ledgerEntries.publicId, ledgerEntries.id),
);
