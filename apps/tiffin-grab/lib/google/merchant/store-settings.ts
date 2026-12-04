import { z } from "zod";
import { ValidationError } from "@foundry/commons";
import { CANADIAN_PROVINCES } from "@foundry/commons/util/address";

export const RETURN_TYPES = ["NO_RETURNS", "NUMBER_OF_DAYS_AFTER_DELIVERY", "LIFETIME_RETURNS"] as const;

/** The store-level values an admin can change and push to Merchant Center. Blank keeps the default (see storeDefaults). */
export const storeSchema = z.object({
  homepageUri: z.string().optional(),
  returnType: z.enum(RETURN_TYPES).optional(),
  returnDays: z.string().optional(),
  returnUri: z.string().optional(),
  serviceEmail: z.string().optional(),
  serviceUri: z.string().optional(),
  addressLines: z.string().optional(),
  locality: z.string().optional(),
  administrativeArea: z.string().optional(),
  postalCode: z.string().optional(),
  shippingName: z.string().optional(),
  shippingPrice: z.string().optional(),
  handlingDays: z.string().optional(),
  transitMinDays: z.string().optional(),
  transitMaxDays: z.string().optional(),
});
export type StoreSaved = z.infer<typeof storeSchema>;
export type StoreValues = Required<StoreSaved>;
export const STORE_KEYS = Object.keys(storeSchema.shape) as (keyof StoreValues)[];

const ONE_LINE_ADDRESS = /^\s*(.+?)\s*,\s*([^,]+?)\s*,\s*([a-z][a-z ]*?)\s+([a-z]\d[a-z])\s?(\d[a-z]\d)\s*(?:,\s*canada\s*)?$/i;

// shortcut: reads only "street, city, province A1A 1A1[, Canada]", province as code or name; any other shape stays blank for the admin to type.
function addressParts(line: string | null | undefined) {
  const [, addressLines = "", locality = "", region = "", fsa = "", ldu = ""] = ONE_LINE_ADDRESS.exec(line ?? "") ?? [];
  const wanted = region.toLowerCase();
  const province = CANADIAN_PROVINCES.find((p) => p.value.toLowerCase() === wanted || p.label.toLowerCase() === wanted)?.value;
  if (!province) return { addressLines: "", locality: "", administrativeArea: "", postalCode: "" };
  return { addressLines, locality, administrativeArea: province, postalCode: `${fsa} ${ldu}`.toUpperCase() };
}

/** What each value is when nobody changed it: what the site says, what checkout charges and the organisation's address. */
export function storeDefaults(i: { origin: string; email: string; deliveryPrice: number; cutoffHour: number; timezone: string; address?: string | null }): StoreValues {
  return {
    homepageUri: i.origin,
    // Food is perishable, and the site's own policy says trial and weekly plans are not refundable.
    returnType: "NO_RETURNS",
    returnDays: "",
    returnUri: `${i.origin}/refund-policy`,
    serviceEmail: i.email,
    serviceUri: `${i.origin}/contact`,
    ...addressParts(i.address),
    shippingName: "Standard delivery",
    shippingPrice: String(i.deliveryPrice),
    handlingDays: "0",
    transitMinDays: "1",
    transitMaxDays: "1",
  };
}

export function resolveStore(saved: StoreSaved, defaults: StoreValues): StoreValues {
  const out = { ...defaults } as Record<string, string>;
  for (const key of STORE_KEYS) {
    const value = saved[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim();
  }
  return out as StoreValues;
}

const onSite = (url: string, origin: string) => url === origin || url.startsWith(`${origin}/`);
const whole = (value: string, max: number) => /^\d+$/.test(value) && Number(value) <= max;

/** Trims what an admin typed, drops blanks, and refuses what Google or the site would reject. */
export function cleanStore(input: Record<string, unknown>, origin: string): StoreSaved {
  const text = (key: string) => (typeof input[key] === "string" ? (input[key] as string).trim() : "");
  const out: Record<string, string> = {};
  const page = (key: "homepageUri" | "returnUri" | "serviceUri", what: string) => {
    const value = text(key);
    if (!value) return;
    if (!onSite(value, origin) || value.length > 2000) throw new ValidationError(`The ${what} must be a page on ${origin}`);
    out[key] = value;
  };
  page("homepageUri", "website");
  page("returnUri", "return policy link");
  page("serviceUri", "customer service link");

  const type = text("returnType");
  if (type) {
    if (!(RETURN_TYPES as readonly string[]).includes(type)) throw new ValidationError("Pick a return type: no returns, returns within some days, or lifetime returns");
    out.returnType = type;
  }
  const days = text("returnDays");
  if (days || type === "NUMBER_OF_DAYS_AFTER_DELIVERY") {
    if (!whole(days, 365) || Number(days) < 1) throw new ValidationError("Return days is a whole number from 1 to 365");
    out.returnDays = days;
  }

  const email = text("serviceEmail");
  if (email) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw new ValidationError("Enter a valid customer service email");
    out.serviceEmail = email;
  }
  for (const key of ["addressLines", "locality"] as const) {
    const value = text(key);
    if (!value) continue;
    if (value.length > 200) throw new ValidationError("An address line can be at most 200 characters");
    out[key] = value;
  }
  const area = text("administrativeArea");
  if (area) {
    if (!/^[A-Za-z]{2}$/.test(area)) throw new ValidationError("The province is two letters, for example ON");
    out.administrativeArea = area.toUpperCase();
  }
  const postal = text("postalCode").replace(/\s+/g, "").toUpperCase();
  if (postal) {
    if (!/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(postal)) throw new ValidationError("Enter a Canadian postal code, for example M5V 2T6");
    out.postalCode = `${postal.slice(0, 3)} ${postal.slice(3)}`;
  }

  const name = text("shippingName");
  if (name) {
    if (name.length > 100) throw new ValidationError("The delivery service name can be at most 100 characters");
    out.shippingName = name;
  }
  const price = text("shippingPrice");
  if (price) {
    if (!/^\d{1,4}(\.\d{1,2})?$/.test(price)) throw new ValidationError("Enter the delivery price as an amount, for example 2.50");
    out.shippingPrice = price;
  }
  for (const [key, label] of [["handlingDays", "Handling"], ["transitMinDays", "Transit"], ["transitMaxDays", "Transit"]] as const) {
    const value = text(key);
    if (!value) continue;
    if (!whole(value, 30)) throw new ValidationError(`${label} days are whole numbers from 0 to 30`);
    out[key] = value;
  }
  if (out.transitMinDays && out.transitMaxDays && Number(out.transitMinDays) > Number(out.transitMaxDays)) {
    throw new ValidationError("Minimum transit days cannot be more than the maximum");
  }
  return out as StoreSaved;
}

export type StoreArea = "website" | "returnPolicy" | "businessInfo" | "shipping";
/** The fields each section of the settings page owns. */
export const SECTION_KEYS: Record<StoreArea, (keyof StoreValues)[]> = {
  website: ["homepageUri"],
  returnPolicy: ["returnType", "returnDays", "returnUri"],
  businessInfo: ["serviceEmail", "serviceUri", "addressLines", "locality", "administrativeArea", "postalCode"],
  shipping: ["shippingName", "shippingPrice", "handlingDays", "transitMinDays", "transitMaxDays"],
};

/** Saves one section: its fields are replaced by what was typed (blank clears), every other section is left as saved. */
export function mergeSection(existing: StoreSaved, area: StoreArea, input: Record<string, unknown>, origin: string): StoreSaved {
  const keys = SECTION_KEYS[area];
  const own = Object.fromEntries(keys.map((k) => [k, input[k]]));
  const rest = Object.fromEntries(Object.entries(existing).filter(([k]) => !keys.includes(k as keyof StoreValues)));
  // Cleaning the whole input is what validates a field against the others (return days against the return type).
  return { ...rest, ...cleanStore(own, origin) };
}

/** Google's OnlineReturnPolicy for Canada. No label, so it is the country's default policy. */
export function returnPolicyBody(v: StoreValues) {
  const base = { countries: ["CA"], returnPolicyUri: v.returnUri };
  if (v.returnType === "NO_RETURNS") return { ...base, policy: { type: "NO_RETURNS" } };
  if (v.returnType === "LIFETIME_RETURNS") return { ...base, policy: { type: "LIFETIME_RETURNS" }, returnMethods: ["BY_MAIL"], itemConditions: ["NEW"] };
  return { ...base, policy: { type: "NUMBER_OF_DAYS_AFTER_DELIVERY", days: v.returnDays }, returnMethods: ["BY_MAIL"], itemConditions: ["NEW"] };
}

/** The BusinessInfo patch and the updateMask naming exactly the parts it carries, so nothing else is touched. */
export function businessInfoBody(v: StoreValues) {
  const hasAddress = Boolean(v.addressLines && v.locality && v.administrativeArea && v.postalCode);
  const customerService = { uri: v.serviceUri, email: v.serviceEmail };
  if (!hasAddress) return { body: { customerService }, mask: "customerService" };
  return {
    body: {
      address: { regionCode: "CA", addressLines: [v.addressLines], locality: v.locality, administrativeArea: v.administrativeArea, postalCode: v.postalCode },
      customerService,
    },
    mask: "address,customerService",
  };
}

const micros = (amount: string) => String(Math.round(Number(amount) * 1_000_000));

/** One flat-rate delivery service for Canada. Google replaces the account's whole shipping setup with this, so the etag guards against a change made meanwhile. */
export function shippingBody(v: StoreValues, ctx: { currency: string; etag: string; cutoffHour: number; timezone: string }) {
  return {
    etag: ctx.etag,
    services: [
      {
        serviceName: v.shippingName,
        active: true,
        deliveryCountries: ["CA"],
        currencyCode: ctx.currency,
        shipmentType: "DELIVERY",
        deliveryTime: {
          minHandlingDays: Number(v.handlingDays),
          maxHandlingDays: Number(v.handlingDays),
          minTransitDays: Number(v.transitMinDays),
          maxTransitDays: Number(v.transitMaxDays),
          cutoffTime: { hour: ctx.cutoffHour, minute: 0, timeZone: ctx.timezone },
        },
        rateGroups: [{ applicableShippingLabels: [], singleValue: { flatRate: { amountMicros: micros(v.shippingPrice), currencyCode: ctx.currency } } }],
      },
    ],
  };
}
