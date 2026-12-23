import { ValidationError } from "@foundry/commons";

/** The URL comes from the browser and is published to Google: only a public upload under `merchant/` is accepted. */
export function merchantImageUrl(url: string, base: string): string {
  const path = url.startsWith(`${base}/public/merchant/`) ? url.slice(base.length) : "";
  if (!/^\/public\/merchant\/[\w-]+\/[a-z0-9._-]+$/.test(path) || path.includes("..")) throw new ValidationError("Upload the image here first");
  return url;
}
