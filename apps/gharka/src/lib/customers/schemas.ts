import { z } from "zod";
import { sourceKey } from "../lead-sources/schemas";

const opt = (max: number) => z.string().trim().max(max).transform((v) => v || undefined).optional();

export const EMIRATES = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"] as const;

export const addressSchema = z.object({
  label: z.string().trim().min(1).max(32).default("Home"),
  building: z.string().trim().min(1).max(160),
  street: opt(160),
  area: z.string().trim().min(1).max(80),
  emirate: z.enum(EMIRATES).default("Dubai"),
  instructions: opt(500),
});
export type AddressInput = z.infer<typeof addressSchema>;

const customerFields = {
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(254).optional().or(z.literal("").transform(() => undefined)),
  phone: opt(32),
  source: sourceKey.optional(),
  notes: opt(2000),
  dietary: opt(1000),
};

// A new customer needs a name and a way to reach them.
export const createCustomerSchema = z
  .object({ ...customerFields, address: addressSchema.optional() })
  .refine((c) => c.email || c.phone, { message: "Add an email or a phone number.", path: ["phone"] });
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z
  .object({ id: z.string().min(1), ...customerFields })
  .refine((c) => c.email || c.phone, { message: "Add an email or a phone number.", path: ["phone"] });
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

export const addAddressSchema = addressSchema.extend({ customerId: z.string().min(1), isDefault: z.boolean().default(false) });
export const customerIdSchema = z.object({ id: z.string().min(1) });

export const SORTS = ["newest", "oldest", "name"] as const;
export const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(SORTS).default("newest"),
  app: z.enum(["yes", "no"]).optional().catch(undefined),
  emirate: z.enum(EMIRATES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1),
});
export type ListInput = z.infer<typeof listSchema>;
