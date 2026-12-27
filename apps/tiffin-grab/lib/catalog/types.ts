import type { WeeklyCutoff } from "@/lib/settings/cutoff-hour";
import type { Ordering, PlanType } from "@/db/schema/enums";
import type { DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";

export interface MealSizeView {
  id: bigint;
  publicId: string;
  key: string;
  name: string;
  description: string | null;
  // Scopes the size to exactly one plan. planId is server-only (FK resolution);
  // planKey crosses the wire so the client filters sizes by their owning plan.
  planId: bigint;
  planKey: string;
  /** Key into `mealStyles`; absent = Tiffins (see mealStyleOf). */
  mealStyle?: string | null;
  /** Its style has delivery days of its own (see styleOptionFits). */
  ownDelivery?: boolean;
  tier: "budget" | "medium" | "premium";
  components: string[];
  // planKey: the row's own diet (a non-veg size can carry a veg sabzi row); undefined if its plan is inactive.
  items: { name: string; category: string; tuAmount: number; planKey?: string; maxTuAmount: number | null; portion: string | null }[];
  kcalMin: number;
  kcalMax: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  basePrice: number;
  discountType: "none" | "percent" | "flat";
  discountValue: number;
  trial: boolean;
  // Hidden per-composition size (lib/custom-meal). Never listed in pickers; see listableMealSizes.
  custom: boolean;
  // False only for a custom size its pricing can no longer price; buildPricingCatalog refuses it.
  priceable: boolean;
  // Holds a category flagged as a weekend dish; without one, Sat/Sun can't be eating days.
  servesWeekends: boolean;
  // Days this size can be eaten and delivered on (meal_sizes.allowed_days); unset/null/[] = every day.
  // Optional so hand-built views (custom meals, fixtures) need not set it. See lib/deliveries/schedule/delivery-days.ts.
  allowedDays?: DayOfWeek[] | null;
}

/** The diets a customer picks from (Veg, Non-Veg). A weekly section's plans sit under one of these and are never a diet themselves. */
export const dietPlans = <P extends { mealStyle?: string | null }>(plans: P[]): P[] => plans.filter((p) => !p.mealStyle);

/** Sizes a picker may offer: never custom sizes, except `keepId` (admin editing an order that already has one). Customers never see custom sizes, renewal included. */
export function listableMealSizes<T extends { custom: boolean; publicId: string; priceable?: boolean }>(sizes: T[], keepId?: string | null): T[] {
  return sizes.filter((m) => !m.custom || (keepId != null && m.publicId === keepId && m.priceable !== false));
}

// Active, in-window rows of the central `discounts` table. targetPublicId null = all rows of that kind.
export interface DealOption {
  /** Share of the food price the configured discounts take off, as the pricing engine applies it. */
  pct: number;
  includes: { name: string; percent: number }[];
}

/** Server-computed deal numbers; the wizard only displays them. */
export interface DealTable {
  /** frequencyKey -> weeks -> option. Discounts are percentages of the food price, so it does not depend on what is picked. Percentages assume the best eating-day tier. */
  options: Record<string, Record<number, DealOption>>;
  /** frequencyKey -> weeks -> whole-percent per-tiffin saving vs that frequency's shortest plan; only lengths saving at least 1%. */
  durationSavings: Record<string, Record<number, number>>;
  /** Only for frequencies with eating-day tiers: frequencyKey -> eating days (1-7) -> the same two tables priced at that many days. */
  byDays?: Record<string, Record<number, { options: Record<number, DealOption>; durationSavings: Record<number, number> }>>;
}

export interface CatalogDiscount {
  key: string;
  name: string;
  kind: "delivery" | "duration";
  targetPublicId: string | null;
  percent: number;
  minWeeks: number | null;
  minEatingDays: number | null;
  /** Delivery or plan length only: units in the whole plan. */
  minTiffins?: number | null;
  foodCategory: string;
}

export const WAIVER_KINDS = ["waiver_delivery", "waiver_base", "waiver_strategy", "waiver_tax"] as const;
export type WaiverKind = (typeof WAIVER_KINDS)[number];

// Active, in-window fee waivers. targetPublicId is the strategy for waiver_strategy, else null.
export interface CatalogWaiver {
  key: string;
  /** Admin-given name, shown to the customer as the bill line ("Launch offer"). */
  name: string;
  kind: WaiverKind;
  targetPublicId: string | null;
  percent: number;
  foodCategory: string;
}

// Server-side snapshot: carries BOTH the internal bigint id (for FK resolution
// in createOrder) and the public_id. The bigint id never leaves the server.
/** A tag: the kind of place (Home, Apartment, Office). Customers pick one, then its strategies. */
export interface StrategyGroupView {
  publicId: string;
  name: string;
  description: string | null;
}

/** Strategies of one tag the customer picks at most one of. */
export interface StrategyConnectionView {
  publicId: string;
  name: string;
  groupId: string;
}

/** A food category as the snapshot carries it. Public prices and limits only; nothing here is secret. */
export type CatalogFoodCategory = {
  key: string;
  name: string;
  template: PlanType;
  ordering: Ordering;
  minUnitsPerWeek: number | null;
  maxUnitsPerWeek: number | null;
  /** null: the shared delivery charge applies. 0 means free. */
  baseDeliveryCharge: number | null;
  /** The weekly section (`mealStyles` key) this category sells. */
  mealStyle?: string | null;
  /** What staff call one of the section's meals; absent = from its name. */
  unitLabel?: string | null;
};

/** Tiffins, Bowls, Paranthas: the choice under the diet. */
export type CatalogMealStyle = { key: string; name: string; description: string | null; icon: string | null };

export interface CatalogSnapshot {
  /** Epoch ms of the next discount start/end; the snapshot's prices are wrong after it. null = no boundary. */
  validUntil?: number | null;
  // plans[].mealStyle / dietPlanKey: set only on a weekly section's plans (see dietPlans).
  /** Active food categories only; a plan whose category is off is not in `plans`. */
  foodCategories?: CatalogFoodCategory[];
  plans: { id: bigint; publicId: string; key: string; name: string; description: string | null; planType: PlanType; foodCategory: string; offeredSlots: string[]; allowedStartDays: string[]; mealStyle?: string | null; dietPlanKey?: string | null }[];
  mealSizes: MealSizeView[];
  /** Active styles in staff order. Sizes of a style that is off are not in `mealSizes`. */
  mealStyles?: CatalogMealStyle[];
  frequencies: { id: bigint; publicId: string; key: string; name: string; daysPerWeek: number; weekdays: string[] | null; foodCategory: string; mealStyle?: string | null }[];
  durations: { id: bigint; publicId: string; weeks: number }[];
  zones: { id: bigint; publicId: string; name: string; radiusKm: number | null; postalPrefixes: string[]; slotWindow: string | null; active: boolean; lat?: number | null; lng?: number | null }[];
  // category key -> display label; callers fall back to the raw key when absent.
  categoryLabels?: Record<string, string>;
  // category key -> its admin-picked icon (lib/catalog/category-icons.ts); unset keys are absent.
  categoryIcons?: Record<string, string>;
  // dish-category key -> add-ons offered with it (see mealSizeAddons).
  addonsByCategory?: Record<string, CatalogAddon[]>;
  minTiffinsPerWeek?: number;
  // App-settings timezone: "today" for start dates is this zone's calendar date.
  timezone?: string;
  // App-settings cutoff hour: after it, tomorrow is no longer a start date.
  cutoffHour?: number;
  weeklyCutoffs?: Readonly<Record<string, WeeklyCutoff>>;
  // The hour without temporary changes: for the public website.
  standingCutoffHour?: number;
  maxTiffinsPerWeek?: number;
  discounts?: CatalogDiscount[];
  waivers?: CatalogWaiver[];
  maxDiscountPct?: number;
  deals?: DealTable;
  deliveryCharges?: {
    baseCharge: number;
    /** Active tags; the customer picks at most one. */
    strategyGroups?: StrategyGroupView[];
    strategyConnections?: StrategyConnectionView[];
    /** Strategies under an active tag only. */
    deliveryStrategies: {
      id: bigint;
      publicId: string;
      name: string;
      description: string | null;
      chargeType: "none" | "fixed" | "percent";
      chargeValue: number;
      active: boolean;
      sortOrder: number;
      groupPublicId?: string | null;
      connectionPublicId?: string | null;
      /** Fixed charges: once per order or per delivery. Absent = once. */
      chargeBasis?: "once" | "per_delivery";
    }[];
    addressTags: {
      id: bigint;
      publicId: string;
      name: string;
      description: string | null;
      chargeType: "none" | "fixed" | "percent";
      chargeValue: number;
      active: boolean;
      sortOrder: number;
    }[];
  };
}

// No internal bigint id crosses the wire: the client selects by publicId and filters by planKey.
export type ClientMealSizeView = Omit<MealSizeView, "id" | "planId">;

export interface ClientCatalogSnapshot {
  /** Active food categories; the schedule card reads a chosen frequency's template from here. */
  foodCategories?: CatalogFoodCategory[];
  plans: { publicId: string; key: string; name: string; description: string | null; planType: PlanType; foodCategory: string; offeredSlots: string[]; allowedStartDays: string[]; mealStyle?: string | null; dietPlanKey?: string | null }[];
  mealSizes: ClientMealSizeView[];
  mealStyles?: CatalogMealStyle[];
  frequencies: { publicId: string; key: string; name: string; daysPerWeek: number; weekdays: string[] | null; foodCategory: string; mealStyle?: string | null }[];
  durations: { publicId: string; weeks: number }[];
  zones: { publicId: string; name: string; radiusKm: number | null; postalPrefixes: string[]; slotWindow: string | null; active: boolean }[];
  categoryLabels?: Record<string, string>;
  categoryIcons?: Record<string, string>;
  addonsByCategory?: Record<string, CatalogAddon[]>;
  minTiffinsPerWeek?: number;
  // App-settings timezone: "today" for start dates is this zone's calendar date.
  timezone?: string;
  // App-settings cutoff hour: after it, tomorrow is no longer a start date.
  cutoffHour?: number;
  weeklyCutoffs?: Readonly<Record<string, WeeklyCutoff>>;
  maxTiffinsPerWeek?: number;
  discounts?: CatalogDiscount[];
  waivers?: CatalogWaiver[];
  maxDiscountPct?: number;
  deals?: DealTable;
  deliveryCharges?: {
    baseCharge: number;
    strategyGroups: StrategyGroupView[];
    strategyConnections: StrategyConnectionView[];
    deliveryStrategies: {
      id: string; // publicId
      name: string;
      description: string | null;
      chargeType: "none" | "fixed" | "percent";
      chargeValue: number;
      groupId: string | null; // tag publicId
      connectionId: string | null; // connected set publicId
      chargeBasis: "once" | "per_delivery";
    }[];
    addressTags: {
      id: string; // publicId
      name: string;
      description: string | null;
      chargeType: "none" | "fixed" | "percent";
      chargeValue: number;
    }[];
  };
}

/** tuAmount: one row's portion in the category's TU; each qty adds one such row per tiffin. */
export type CatalogAddon = { key: string; name: string; category: string; planKey?: string | null; tuAmount: number; pricePerTiffin: number; maxQty: number; portion?: string | null };

/**
 * Independent of the meal size's rows and plan: each add-on picks from its own plan's menu and is offered when that
 * menu releases its category (plan.offeredSlots).
 * The one eligibility rule for the wizard, the admin order form and server pricing.
 */
export function mealSizeAddons(
  catalog: { plans: { key: string; offeredSlots: string[] }[]; addonsByCategory?: Record<string, CatalogAddon[]> },
): CatalogAddon[] {
  const slots = new Map(catalog.plans.map((p) => [p.key, p.offeredSlots]));
  return Object.values(catalog.addonsByCategory ?? {}).flat()
    .filter((a) => (a.planKey != null && slots.get(a.planKey)?.includes(a.category)) ?? false);
}

export function toClientCatalog(snapshot: CatalogSnapshot): ClientCatalogSnapshot {
  const dropId = <T extends { id: bigint }>(row: T): Omit<T, "id"> => {
    const { id: _id, ...rest } = row;
    return rest;
  };
  const dropMealIds = (row: MealSizeView): ClientMealSizeView => {
    const { id: _id, planId: _planId, ...rest } = row;
    return rest;
  };
  return {
    foodCategories: snapshot.foodCategories,
    plans: snapshot.plans.map(dropId),
    mealSizes: snapshot.mealSizes.map(dropMealIds),
    mealStyles: snapshot.mealStyles,
    frequencies: snapshot.frequencies.map(dropId),
    durations: snapshot.durations.map(dropId),
    zones: snapshot.zones.map(dropId),
    categoryLabels: snapshot.categoryLabels,
    categoryIcons: snapshot.categoryIcons,
    addonsByCategory: snapshot.addonsByCategory,
    minTiffinsPerWeek: snapshot.minTiffinsPerWeek,
    timezone: snapshot.timezone,
    cutoffHour: snapshot.cutoffHour,
    weeklyCutoffs: snapshot.weeklyCutoffs,
    maxTiffinsPerWeek: snapshot.maxTiffinsPerWeek,
    discounts: snapshot.discounts,
    waivers: snapshot.waivers,
    maxDiscountPct: snapshot.maxDiscountPct,
    deals: snapshot.deals,
    deliveryCharges: snapshot.deliveryCharges
      ? {
          baseCharge: snapshot.deliveryCharges.baseCharge,
          strategyGroups: snapshot.deliveryCharges.strategyGroups ?? [],
          strategyConnections: snapshot.deliveryCharges.strategyConnections ?? [],
          deliveryStrategies: snapshot.deliveryCharges.deliveryStrategies
            .filter((d) => d.active)
            .map((d) => ({
              id: d.publicId,
              name: d.name,
              description: d.description,
              chargeType: d.chargeType,
              chargeValue: d.chargeValue,
              groupId: d.groupPublicId ?? null,
              connectionId: d.connectionPublicId ?? null,
              chargeBasis: d.chargeBasis ?? "once",
            })),
          addressTags: snapshot.deliveryCharges.addressTags
            .filter((a) => a.active)
            .map((a) => ({
              id: a.publicId,
              name: a.name,
              description: a.description,
              chargeType: a.chargeType,
              chargeValue: a.chargeValue,
            })),
        }
      : undefined,
  };
}
