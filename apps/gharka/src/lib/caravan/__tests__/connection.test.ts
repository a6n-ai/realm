import { env } from "cloudflare:test";
import { beforeAll, expect, test, vi } from "vitest";
import { orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import type { Env } from "../../../env";
import { caravanFor } from "../connection";

beforeAll(async () => {
  await applyMigrations();
  await orgStmt().run();
});

test("a key is checked, stored sealed, used, and forgotten on disconnect", async () => {
  const getSchema = vi.fn(async (key: string) => (key === "ck_good" ? { ok: true, data: { version: 1, schema: {} } } : { ok: false, status: 401, error: "no" }));
  const listDeliveries = vi.fn(async () => ({ ok: true, data: [] }));
  const caravan = await caravanFor({ ...env, CARAVAN: { getSchema, listDeliveries } } as unknown as Env, getDb(env), TEST_ORG);

  await expect(caravan.connect("ck_bad")).rejects.toThrow("did not accept");
  expect(await caravan.client()).toBeNull();

  await caravan.connect("ck_good");
  expect((await caravan.status()).connected).toBe(true);
  const row = await env.DB.prepare("select data from integrations_config where organization_id = ?").bind(TEST_ORG).first<{ data: string }>();
  expect(row?.data).toContain("caravan");
  expect(row?.data).not.toContain("ck_good");
  await (await caravan.client())?.listDeliveries("2026-12-28");
  expect(listDeliveries).toHaveBeenCalledWith("ck_good", "2026-12-28");

  await caravan.disconnect();
  expect(await caravan.status()).toMatchObject({ connected: false, hasKey: false });
});
