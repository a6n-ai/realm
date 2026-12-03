import type { StoreArea, StoreValues } from "@/lib/google/merchant/store-settings";

export type Field = { key: keyof StoreValues; label: string; help?: string };
export const RETURN_LABEL: Record<string, string> = {
  NO_RETURNS: "No returns",
  NUMBER_OF_DAYS_AFTER_DELIVERY: "Returns within some days of delivery",
  LIFETIME_RETURNS: "Returns at any time",
};

/** The four parts of the store Merchant Center asks about, in the order the page shows them. */
export const STORE_SECTIONS: { area: StoreArea; title: string; description: string; fields: Field[] }[] = [
  {
    area: "website",
    title: "Website",
    description: "The address Merchant Center holds for your store. Changing it means claiming the new address again.",
    fields: [{ key: "homepageUri", label: "Website" }],
  },
  {
    area: "returnPolicy",
    title: "Return policy",
    description: "Food is perishable, so the default is no returns. This becomes Canada's default return policy in Merchant Center.",
    fields: [
      { key: "returnType", label: "Returns" },
      { key: "returnDays", label: "Days to return", help: "Only for returns within some days." },
      { key: "returnUri", label: "Return policy page" },
    ],
  },
  {
    area: "businessInfo",
    title: "Customer service and address",
    description: "Shown to shoppers. An empty address field uses your organisation's saved address, and syncing replaces the one in Merchant Center. With no saved address, Merchant Center keeps its own.",
    fields: [
      { key: "serviceEmail", label: "Customer service email" },
      { key: "serviceUri", label: "Customer service page" },
      { key: "addressLines", label: "Street address" },
      { key: "locality", label: "City" },
      { key: "administrativeArea", label: "Province", help: "Two letters, for example ON." },
      { key: "postalCode", label: "Postal code" },
    ],
  },
  {
    area: "shipping",
    title: "Delivery",
    description: "One flat-rate delivery service for Canada. Syncing replaces every shipping service in Merchant Center.",
    fields: [
      { key: "shippingName", label: "Service name" },
      { key: "shippingPrice", label: "Delivery price", help: "Charged on every listing." },
      { key: "handlingDays", label: "Days to prepare", help: "0 means made and sent the same day." },
      { key: "transitMinDays", label: "Fewest days to deliver" },
      { key: "transitMaxDays", label: "Most days to deliver" },
    ],
  },
];
