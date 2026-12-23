import { z } from "zod";

// What the server function accepts. The real limits are detailsSchema's, so a miss answers "invalid" and not a bare 400.
const text = z.string().max(500);
export const detailsInputSchema = z.object({ name: text, phone: text, email: text, address: text, city: text });

export const detailsSchema = z.object({
  name: z.string().transform((s) => s.trim().replace(/\s+/g, " ")).pipe(z.string().min(1).max(80)),
  phone: z.string().trim().max(30).regex(/^[0-9 +()-]*$/),
  email: z.string().trim().pipe(z.literal("").or(z.email().max(120))),
  address: z.string().trim().max(200),
  city: z.string().trim().max(80),
});

export type Details = z.input<typeof detailsSchema>;
