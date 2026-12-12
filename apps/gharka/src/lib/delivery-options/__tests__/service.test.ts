import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createSettingsService } from "../../settings/service";
import { createDeliveryOptionsService } from "../service";

const owner = actorOf("usr_o", "Olive", "owner");
const svc = () => createDeliveryOptionsService(getDb(env), TEST_ORG);
const rules = () => createSettingsService(getDb(env), TEST_ORG).rules();
const added = async (res: Promise<{ ok: boolean; id?: string }>) => (await res).id as string;

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from delivery_frequencies"),
    env.DB.prepare("delete from duration_packages"),
    env.DB.prepare("delete from app_settings"),
    env.DB.prepare("delete from audit_log"),
    orgStmt(),
    env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 0, 0)"),
  ]);
});

test("a frequency keeps its days in week order and is audited", async () => {
  const id = await added(svc().saveFrequency({ name: "MWF", weekdays: ["fri", "mon", "wed", "mon"] }, owner));
  expect((await svc().list()).frequencies).toEqual([{ id, name: "MWF", weekdays: ["mon", "wed", "fri"], active: true }]);
  expect((await env.DB.prepare("select count(*) n from audit_log where target = ?").bind(id).first<{ n: number }>())?.n).toBe(1);
});

test("two frequencies cannot share a name", async () => {
  await svc().saveFrequency({ name: "MWF", weekdays: ["mon"] }, owner);
  expect(await svc().saveFrequency({ name: " mwf ", weekdays: ["tue"] }, owner)).toEqual({ ok: false, code: "duplicate" });
});

test("durations list shortest first and a length is added once", async () => {
  await svc().saveDuration({ days: 26 }, owner);
  const three = await added(svc().saveDuration({ days: 3 }, owner));
  expect((await svc().list()).durations.map((d) => d.days)).toEqual([3, 26]);
  expect(await svc().saveDuration({ days: 26 }, owner)).toEqual({ ok: false, code: "duplicate" });
  expect(await svc().saveDuration({ id: three, days: 6 }, owner)).toEqual({ ok: true, id: three });
});

test("a duration can be named, and a blank name is no name", async () => {
  const id = await added(svc().saveDuration({ days: 12, label: "2 weeks" }, owner));
  expect((await svc().list()).durations).toEqual([{ id, days: 12, label: "2 weeks", active: true }]);
  await svc().saveDuration({ id, days: 12, label: "" }, owner);
  expect((await svc().list()).durations[0]?.label).toBeNull();
});

test("updating a duration without a label keeps its name, and an empty label clears it", async () => {
  const id = await added(svc().saveDuration({ days: 12, label: "2 weeks" }, owner));
  await svc().saveDuration({ id, days: 14 }, owner);
  expect((await svc().list()).durations).toEqual([{ id, days: 14, label: "2 weeks", active: true }]);
  await svc().saveDuration({ id, days: 14, label: "" }, owner);
  expect((await svc().list()).durations[0]?.label).toBeNull();
});

test("saving an unknown row says not found", async () => {
  expect(await svc().saveDuration({ id: "dur_none", days: 9 }, owner)).toEqual({ ok: false, code: "not_found" });
  expect(await svc().setActive({ kind: "frequency", id: "frq_none", active: false }, owner)).toEqual({ ok: false, code: "not_found" });
});

test("with no frequency the kitchen's own days apply", async () => {
  expect((await rules()).deliveryDays).toEqual([1, 2, 3, 4, 5, 6]);
});

test("active frequencies decide the delivery days, and the stored days stay for older orders", async () => {
  await svc().saveFrequency({ name: "MWF", weekdays: ["mon", "wed", "fri"] }, owner);
  const sunday = await added(svc().saveFrequency({ name: "Sunday", weekdays: ["sun"] }, owner));
  expect(await rules()).toMatchObject({ deliveryDays: [0, 1, 3, 5], kitchenDays: [1, 2, 3, 4, 5, 6] });
  await svc().setActive({ kind: "frequency", id: sunday, active: false }, owner);
  expect((await rules()).deliveryDays).toEqual([1, 3, 5]);
});
