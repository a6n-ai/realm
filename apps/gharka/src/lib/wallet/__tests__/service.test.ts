import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createPaymentService } from "../../payments/service";
import { createWalletService } from "../service";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const wallet = () => createWalletService(getDb(env), TEST_ORG, () => NOW);
const payments = () => createPaymentService(getDb(env), TEST_ORG, () => NOW);
const balance = async () => (await wallet().forCustomer("cus_a"))?.balanceAed;

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from wallet_entries"),
    env.DB.prepare("delete from payments"),
    env.DB.prepare("delete from order_activity"),
    env.DB.prepare("delete from orders"),
    env.DB.prepare("delete from customers"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    orgStmt(),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name) values ('cus_a', ?, ?, ?, 'Asha')").bind(NOW, NOW, TEST_ORG),
    env.DB.prepare(`insert into orders (id, created_at, updated_at, organization_id, customer_id, plan_key, tier, days, start_date, price_per_day, total)
      values ('ord_a', ?, ?, ?, 'cus_a', 'balanced', 'M', 6, '2026-12-09', 9000, 54000)`).bind(NOW, NOW, TEST_ORG),
  ]);
});

test("credits and debits move the balance, and a debit never takes it below zero", async () => {
  await wallet().adjust({ customerId: "cus_a", direction: "credit", amountAed: 100, note: "Late delivery" }, owner);
  expect(await wallet().adjust({ customerId: "cus_a", direction: "debit", amountAed: 150, note: "x" }, owner)).toEqual({ ok: false, code: "insufficient" });
  await wallet().adjust({ customerId: "cus_a", direction: "debit", amountAed: 30, note: "Correction" }, owner);
  expect(await balance()).toBe(70);
  expect((await wallet().list({ page: 1 })).rows).toEqual([expect.objectContaining({ customerName: "Asha", balanceAed: 70 })]);
});

test("paying from the wallet spends the credit and pays the order; too little credit changes nothing", async () => {
  await wallet().adjust({ customerId: "cus_a", direction: "credit", amountAed: 100, note: "Goodwill" }, owner);
  expect(await wallet().pay("ord_a", 120, owner)).toEqual({ ok: false, code: "insufficient" });
  expect((await payments().forOrder("ord_a"))?.payments).toHaveLength(0);
  expect(await wallet().pay("ord_a", 600, owner)).toEqual({ ok: false, code: "overpay" });

  const paid = await wallet().pay("ord_a", 100, owner);
  expect(paid).toMatchObject({ ok: true });
  expect(await balance()).toBe(0);
  const money = await payments().forOrder("ord_a");
  expect(money).toMatchObject({ paidAed: 100, outstandingAed: 440, walletAed: 0 });

  // Refunding a wallet payment puts the money back in the wallet.
  await payments().refund({ id: (paid as { id: string }).id, amountAed: 40 }, owner);
  expect(await balance()).toBe(40);
});

test("the balance filter narrows rows and pages, and a page past the end shows the last", async () => {
  const seed = (org: string, prefix: string, count: number) => [
    env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO customers (id, created_at, updated_at, organization_id, name) SELECT '${prefix}' || i, i, i, '${org}', 'N' || i FROM n`),
    env.DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
      INSERT INTO wallet_entries (id, created_at, organization_id, customer_id, amount, type) SELECT '${prefix}c' || i, i, '${org}', '${prefix}' || i, i * 100, 'credit' FROM n`),
  ];
  await env.DB.batch([
    env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_c2', 'C2', 'c2', ?)").bind(NOW),
    ...seed(TEST_ORG, "cus_own", 26),
    ...seed("org_c2", "cus_other", 30),
    env.DB.prepare("insert into wallet_entries (id, created_at, organization_id, customer_id, amount, type) values ('spent', 99, ?, 'cus_own5', -500, 'debit')").bind(TEST_ORG),
  ]);
  expect(await wallet().list({ page: 9 })).toMatchObject({ page: 2, pages: 2, rows: [{ customerId: "cus_own5" }] });
  expect(await wallet().list({ balance: "credit", page: 9 })).toMatchObject({ page: 1, pages: 1 });
  expect(await wallet().list({ balance: "zero", page: 9 })).toMatchObject({ page: 1, pages: 1, rows: [{ customerId: "cus_own5" }] });
});
