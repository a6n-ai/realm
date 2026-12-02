import { z } from "zod";
import { ValidationError } from "@foundry/commons";

/** What an admin may change on one listing. Anything left out keeps its default (see buildProducts). Price and delivery are never here: they must match the site. Availability is always in stock: everything is made fresh and delivered. */
export const detailsSchema = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  link: z.string().optional(),
  brand: z.string().optional(),
  productType: z.string().optional(),
  googleCategory: z.string().optional(),
});
export type ListingDetails = z.infer<typeof detailsSchema>;

// Google's own limits for these attributes.
const LIMITS = { title: 150, description: 5000, brand: 70, productType: 750 } as const;
const LABEL = { title: "Title", description: "Description", brand: "Brand", productType: "Product type" } as const;

/** Trims what an admin typed, drops blanks, and refuses a value Google or the site would reject. */
export function cleanDetails(input: Record<string, unknown>, origin: string): ListingDetails {
  const text = (key: string) => (typeof input[key] === "string" ? (input[key] as string).trim() : "");
  const out: ListingDetails = {};
  for (const key of ["title", "description", "brand", "productType"] as const) {
    const value = text(key);
    if (!value) continue;
    if (value.length > LIMITS[key]) throw new ValidationError(`${LABEL[key]} can be at most ${LIMITS[key]} characters`);
    out[key] = value;
  }
  const link = text("link");
  if (link) {
    // Google checks the page's price against the feed, so the link must stay on this site.
    if (!link.startsWith(`${origin}/`) || link.length > 2000) throw new ValidationError(`The link must be a page on ${origin}`);
    out.link = link;
  }
  const category = text("googleCategory");
  if (category) {
    if (!/^\d{1,7}$/.test(category)) throw new ValidationError("The Google category is a number, for example 5814");
    out.googleCategory = category;
  }
  return out;
}
