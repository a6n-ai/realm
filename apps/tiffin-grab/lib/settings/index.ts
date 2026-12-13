import { UpdatableRepository } from "@foundry/database";
import { ValidationError, tzToDefaultCountry, formatMoney, zonedDateIso } from "@foundry/commons";
import { addDaysIso } from "@foundry/commons/util/dates";
import { asc, isNull } from "drizzle-orm";
import type { Country as CountryCode } from "react-phone-number-input";
import { configCache } from "@/lib/cache";
import { db, type Tx } from "@/db/client";
import { APP_DEFAULTS, app, cutoffChanges, foodCategories } from "@/db/schema";
import { cutoffHourOn, type CutoffChange, type CutoffRules, type WeeklyCutoff } from "./cutoff-hour";
import { SessionUpdatableService } from "@/lib/services/session-service";

// app_settings is a single global row read on hot paths (cutoff calc, every
// inbound inquiry's owner resolution) and written only by admins. Cache it; the
// concrete service below evicts on every write. 60s TTL bounds cross-isolate
// staleness (each Worker isolate holds its own L1 copy).
export const settingsCache = configCache("app-settings");

// The service owns cache eviction, not the drizzle base: each write busts after super.
class AppSettingsService extends SessionUpdatableService<typeof app> {
  async create(values: Record<string, unknown>): Promise<typeof app.$inferSelect> {
    const row = await super.create(values);
    await settingsCache.evictAll();
    return row;
  }

  async update(publicId: string, patch: Record<string, unknown>): Promise<typeof app.$inferSelect> {
    const row = await super.update(publicId, patch);
    await settingsCache.evictAll();
    return row;
  }
}

const appSettingsEntity = new AppSettingsService(
  new UpdatableRepository(db, app, app.publicId, app.id),
);

// The one place the app row is written or first created; goes through the entity so the cache is evicted.
export async function saveSetting(patch: Record<string, unknown>): Promise<void> {
  const [row] = await db.select({ publicId: app.publicId }).from(app).limit(1);
  if (row) await appSettingsEntity.update(row.publicId, patch);
  else await appSettingsEntity.create({ ...APP_DEFAULTS, ...patch });
}

const liveCutoffChanges = (tx: Tx | typeof db = db): Promise<CutoffChange[]> =>
  tx.select({ fromDate: cutoffChanges.fromDate, untilDate: cutoffChanges.untilDate, hour: cutoffChanges.hour, createdAt: cutoffChanges.createdAt })
    .from(cutoffChanges).where(isNull(cutoffChanges.cancelledAt)).orderBy(asc(cutoffChanges.createdAt), asc(cutoffChanges.id));

async function weeklyCutoffs(tx: Tx | typeof db = db): Promise<Record<string, WeeklyCutoff>> {
  const rows = await tx.select({ key: foodCategories.key, weekday: foodCategories.cutoffWeekday, hour: foodCategories.cutoffHour }).from(foodCategories);
  return Object.fromEntries(rows.flatMap((r) => (r.weekday && r.hour != null ? [[r.key, { weekday: r.weekday, hour: r.hour }]] : [])));
}

/** Uncached, for writes that re-stamp delivery rows: another isolate's cached copy may be behind. */
export async function readCutoffSettings(tx: Tx | typeof db = db): Promise<CutoffRules> {
  const [row] = await tx.select({ timezone: app.timezone, cutoffHour: app.cutoffHour }).from(app).limit(1);
  return {
    timezone: row?.timezone ?? APP_DEFAULTS.timezone,
    baseCutoffHour: row?.cutoffHour ?? APP_DEFAULTS.cutoffHour,
    cutoffChanges: await liveCutoffChanges(tx),
    weeklyCutoffs: await weeklyCutoffs(tx),
  };
}

type AppSettings = CutoffRules & {
  /** The hour that applies to tomorrow's delivery. Never write it back: the stored value is baseCutoffHour. */
  cutoffHour: number;
  /** The same without temporary changes: what the website and listings state. */
  standingCutoffHour: number;
  currency: string;
  defaultCountry: CountryCode;
  minTiffinsPerWeek: number;
  maxTiffinsPerWeek: number;
  maxDiscountPct: number;
};

export async function getAppSettings(): Promise<AppSettings> {
  const stored = await settingsCache.getOrSet("settings", async () => {
    // Only the columns returned below: this is the cache-miss read of every isolate.
    const [[row], changes, weekly] = await Promise.all([
      db
        .select({ timezone: app.timezone, cutoffHour: app.cutoffHour, currency: app.currency, minTiffinsPerWeek: app.minTiffinsPerWeek, maxTiffinsPerWeek: app.maxTiffinsPerWeek, maxDiscountPct: app.maxDiscountPct, defaultCountry: app.defaultCountry })
        .from(app)
        .limit(1),
      liveCutoffChanges(),
      weeklyCutoffs(),
    ]);
    const timezone = row?.timezone ?? APP_DEFAULTS.timezone;
    return {
      timezone,
      baseCutoffHour: row?.cutoffHour ?? APP_DEFAULTS.cutoffHour,
      cutoffChanges: changes,
      weeklyCutoffs: weekly,
      currency: row?.currency ?? APP_DEFAULTS.currency,
      minTiffinsPerWeek: row?.minTiffinsPerWeek ?? APP_DEFAULTS.minTiffinsPerWeek,
      maxTiffinsPerWeek: row?.maxTiffinsPerWeek ?? APP_DEFAULTS.maxTiffinsPerWeek,
      maxDiscountPct: row?.maxDiscountPct ?? APP_DEFAULTS.maxDiscountPct,
      defaultCountry: (row?.defaultCountry as CountryCode | null) ?? tzToDefaultCountry(timezone),
    };
  });
  // Outside the cache: "tomorrow" moves at midnight.
  const tomorrow = addDaysIso(zonedDateIso(Date.now(), stored.timezone), 1);
  return {
    ...stored,
    cutoffHour: cutoffHourOn(tomorrow, stored.baseCutoffHour, stored.cutoffChanges),
    standingCutoffHour: cutoffHourOn(tomorrow, stored.baseCutoffHour, stored.cutoffChanges.filter((c) => c.untilDate == null)),
  };
}

export async function getMoneyFormatter(opts?: { whole?: boolean; narrow?: boolean }): Promise<(amount: number) => string> {
  const { currency } = await getAppSettings();
  return (amount) => formatMoney(amount, currency, opts);
}

export async function saveGeneralSettings(input: {
  timezone?: string;
  cutoffHour?: number;
  currency?: string;
  defaultCountry?: CountryCode | null;
  defaultMaxPauses?: number | null;
  defaultMaxPauseDaysTotal?: number | null;
  defaultMaxPauseStretchDays?: number | null;
  minTiffinsPerWeek?: number;
  maxTiffinsPerWeek?: number;
  maxDiscountPct?: number;
}): Promise<void> {
  const [row0] = await db.select({ min: app.minTiffinsPerWeek, max: app.maxTiffinsPerWeek }).from(app).limit(1);
  const min = input.minTiffinsPerWeek ?? row0?.min ?? APP_DEFAULTS.minTiffinsPerWeek;
  const max = input.maxTiffinsPerWeek ?? row0?.max ?? APP_DEFAULTS.maxTiffinsPerWeek;
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max > 7 || min > max) {
    throw new ValidationError("Tiffins per week must be whole numbers with 1 ≤ min ≤ max ≤ 7");
  }
  const maxDiscountPct = input.maxDiscountPct;
  if (maxDiscountPct !== undefined && (!Number.isInteger(maxDiscountPct) || maxDiscountPct < 0 || maxDiscountPct > 100)) {
    throw new ValidationError("Max discount must be a whole percent from 0 to 100");
  }
  const [row] = await db.select({ publicId: app.publicId, currency: app.currency }).from(app).limit(1);
  // currency is optional here (the general settings form may not send it yet);
  // preserve the existing value, falling back to the default.
  const patch = {
    currency: input.currency ?? row?.currency ?? APP_DEFAULTS.currency,
    // undefined = leave unchanged; null = clear (unlimited / timezone fallback).
    ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
    ...(input.cutoffHour !== undefined ? { cutoffHour: input.cutoffHour } : {}),
    minTiffinsPerWeek: min,
    maxTiffinsPerWeek: max,
    ...(maxDiscountPct !== undefined ? { maxDiscountPct } : {}),
    ...(input.defaultCountry !== undefined ? { defaultCountry: input.defaultCountry } : {}),
    ...(input.defaultMaxPauses !== undefined ? { defaultMaxPauses: input.defaultMaxPauses } : {}),
    ...(input.defaultMaxPauseDaysTotal !== undefined ? { defaultMaxPauseDaysTotal: input.defaultMaxPauseDaysTotal } : {}),
    ...(input.defaultMaxPauseStretchDays !== undefined ? { defaultMaxPauseStretchDays: input.defaultMaxPauseStretchDays } : {}),
  };
  await saveSetting(patch);
}

// Raw stored value for the settings editor: NULL means "auto (from timezone)".
// getAppSettings resolves that fallback, so the form can't tell auto from explicit.
export async function getDefaultCountrySetting(): Promise<CountryCode | null> {
  const [row] = await db.select({ dc: app.defaultCountry }).from(app).limit(1);
  return (row?.dc as CountryCode | null) ?? null;
}

// Raw stored pause-limit defaults for the settings editor: NULL means unlimited
// (no client-side derivation to hide, unlike defaultCountry).
export async function getPauseDefaultsSetting(): Promise<{
  defaultMaxPauses: number | null;
  defaultMaxPauseDaysTotal: number | null;
  defaultMaxPauseStretchDays: number | null;
}> {
  const [row] = await db
    .select({
      defaultMaxPauses: app.defaultMaxPauses,
      defaultMaxPauseDaysTotal: app.defaultMaxPauseDaysTotal,
      defaultMaxPauseStretchDays: app.defaultMaxPauseStretchDays,
    })
    .from(app)
    .limit(1);
  return {
    defaultMaxPauses: row?.defaultMaxPauses ?? null,
    defaultMaxPauseDaysTotal: row?.defaultMaxPauseDaysTotal ?? null,
    defaultMaxPauseStretchDays: row?.defaultMaxPauseStretchDays ?? null,
  };
}
