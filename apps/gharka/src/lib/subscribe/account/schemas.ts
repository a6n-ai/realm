import { z } from "zod";
import { addressSchema } from "../../customers/schemas";

const id = z.string().min(1).max(64);

export const saveAddressSchema = z.object({ id: id.optional(), address: addressSchema, isDefault: z.boolean().default(false) });
export type SaveAddressInput = z.output<typeof saveAddressSchema>;

export const addressIdSchema = z.object({ id });

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().max(32).optional(),
  dietary: z.string().trim().max(1000).optional(),
});
export type ProfileInput = z.output<typeof profileSchema>;

export const marketingSchema = z.object({ on: z.boolean() });
