import { ValidationError } from "@foundry/commons";
import { merchantImageUrl } from "./images";

export type ImageDeps = {
  /** Keys of the sizes TiffinGrab lists right now. */
  onSale: () => Promise<string[]>;
  /** Where public uploads live: a stored URL must start with it. */
  base: string;
  images: { get: () => Promise<Record<string, string>>; set: (next: Record<string, string>) => Promise<void> };
};

/** Saves (or, with null, removes) the image of one meal size. Removing is always allowed: a size no longer listed can still have an image. */
export async function setSizeImage(mealKey: string, url: string | null, deps: ImageDeps): Promise<void> {
  if (url !== null && !(await deps.onSale()).includes(mealKey)) throw new ValidationError("That size is not on sale");
  const next = { ...(await deps.images.get()) };
  if (url === null) delete next[mealKey];
  else next[mealKey] = merchantImageUrl(String(url), deps.base);
  await deps.images.set(next);
}
