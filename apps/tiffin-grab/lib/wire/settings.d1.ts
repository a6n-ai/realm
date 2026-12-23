// App settings and cutoffs as the app calls them: PG names and argument order, with the db and the signed-in staff member bound here.
// Reading the app settings is open (checkout, the website and every screen state the timezone, currency and cutoff). Everything that
// changes a setting needs settings:write, checked here. The raw `saveSetting` patch is deliberately not exported: each settings module
// (payments, discounts, wallet, ...) writes its own validated key and carries its own permission.
import { AuthError, formatMoney } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { requirePermission } from "@/lib/auth/guards.d1";
import { getSession } from "@/lib/auth/session.d1";
import { rebaseOpenCutoffs } from "@/lib/deliveries/cutoff-rebase.d1";
import * as categories from "@/lib/settings/category-cutoff.d1";
import * as changes from "@/lib/settings/cutoff-changes.d1";
import { settingsCache } from "@/lib/settings/settings-cache";
import * as app from "@/lib/settings/settings.d1";

export type { CategoryCutoff } from "@/lib/settings/category-cutoff.d1";
export type { CutoffChangeInput, CutoffChangeView } from "@/lib/settings/cutoff-changes.d1";
export type { GeneralSettingsInput as SaveGeneralSettingsInput } from "@/lib/settings/settings.d1";
type Unused = unknown;

const fx = { evict: () => settingsCache.evictAll() };
async function writer(perm: Parameters<typeof requirePermission>[0] = { settings: ["write"] }): Promise<string> {
  await requirePermission(perm);
  const session = await getSession();
  if (!session?.user) throw new AuthError("Sign in to continue");
  return session.user.id;
}

export const getAppSettings = () => app.getAppSettingsD1(db);
export const getDefaultCountrySetting = () => app.getDefaultCountrySettingD1(db);
export const readCutoffSettings = (_tx?: Unused) => app.readCutoffSettingsD1(db);
export async function getMoneyFormatter(opts?: { whole?: boolean; narrow?: boolean }): Promise<(amount: number) => string> {
  const { currency } = await getAppSettings();
  return (amount) => formatMoney(amount, currency, opts);
}
export async function getPauseDefaultsSetting() {
  await requirePermission({ settings: ["read"] });
  return app.getPauseDefaultsSettingD1(db);
}

export async function saveGeneralSettings(input: app.GeneralSettingsInput): Promise<void> {
  return app.saveGeneralSettingsD1(db, input, await writer());
}
/** Saves the general settings, then re-stamps the open deliveries' cutoffs under the new rules. */
export async function setAppSettings(input: app.GeneralSettingsInput): Promise<void> {
  await saveGeneralSettings(input);
  await rebaseOpenCutoffs(db, await readCutoffSettings());
}

export const listCutoffChanges = () => changes.listCutoffChanges(db, fx);
export async function cutoffChangesPageData() {
  await requirePermission({ settings: ["read"] });
  return changes.cutoffChangesPageData(db, fx);
}
export async function createCutoffChange(input: changes.CutoffChangeInput, _actorId?: Unused) {
  return changes.createCutoffChange(db, input, await writer(), fx);
}
export async function cancelCutoffChange(publicId: string, _actorId?: Unused, notify = true) {
  return changes.cancelCutoffChange(db, publicId, await writer(), notify, fx);
}
export async function listCategoryCutoffs() {
  await requirePermission({ settings: ["read"] });
  return categories.listCategoryCutoffs(db);
}
export async function setCategoryCutoff(input: Parameters<typeof categories.setCategoryCutoff>[1], _actorId?: Unused) {
  return categories.setCategoryCutoff(db, input, await writer(), fx);
}
