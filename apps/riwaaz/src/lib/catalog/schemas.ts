import { z } from "zod";

const blank = (v: string | undefined) => v || undefined;
const text = (max: number) => z.string().trim().max(max).transform(blank).optional();

export const saveCategorySchema = z.object({
  // Absent for a new category: the key is made from the name and never changes.
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(80),
  blurb: text(400),
  active: z.boolean().default(true),
});
export type SaveCategoryInput = z.infer<typeof saveCategorySchema>;

export const saveProductSchema = z.object({
  id: z.string().min(1).optional(),
  categoryId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  description: text(2000),
  // Paise. Null: made to order, priced on request.
  price: z.number().int().min(0).max(100_000_000).nullable().default(null),
  occasions: text(200),
  active: z.boolean().default(true),
});
export type SaveProductInput = z.infer<typeof saveProductSchema>;

export const productListSchema = z.object({
  categoryId: z.string().max(64).optional().catch(undefined),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type ProductListInput = z.infer<typeof productListSchema>;
export const catalogIdSchema = z.object({ id: z.string().min(1) });
