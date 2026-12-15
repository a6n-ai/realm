import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import * as s from "@/db/d1/schema";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import { pageOrderD1 } from "../page-order.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

it("sorts NULLs where Postgres does: last ascending, first descending", async () => {
  const { user, order } = await seedOrder(h.db, "active");
  await h.db.insert(s.walletLedger).values(
    [null, "a", "b"].map((memo, i) => ({ userId: user.id, direction: "credit", sourceType: "x", sourceId: `n${order.id}${i}`, coins: 1, memo })) as never,
  );
  const memos = async (dir: "asc" | "desc") =>
    (await h.db.select({ memo: s.walletLedger.memo }).from(s.walletLedger).where(sql`${s.walletLedger.userId} = ${user.id}`)
      .orderBy(...pageOrderD1(dir, s.walletLedger.memo, s.walletLedger.id))).map((r) => r.memo);
  expect(await memos("asc")).toEqual(["a", "b", null]);
  expect(await memos("desc")).toEqual([null, "b", "a"]);
});
