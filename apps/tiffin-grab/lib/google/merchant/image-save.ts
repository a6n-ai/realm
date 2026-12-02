import { ValidationError } from "@foundry/commons";
import { merchantImageUrl } from "./images";

export type ImageDeps = {
  /** Keys of the sizes TiffinGrab lists right now. */
  onSale: () => Promise<string[]>;
  /** Where public uploads live: a stored URL must start with it. */
  base: string;
  /** Writes the photo on the meal size; null removes it. */
  save: (mealKey: string, url: string | null) => Promise<void>;
};

/** Saves (or, with null, removes) the photo of one meal size. Removing is always allowed: a size no longer listed can still have an image. */
export async function setSizeImage(mealKey: string, url: string | null, deps: ImageDeps): Promise<void> {
  if (url !== null && !(await deps.onSale()).includes(mealKey)) throw new ValidationError("That size is not on sale");
  await deps.save(mealKey, url === null ? null : merchantImageUrl(String(url), deps.base));
}
