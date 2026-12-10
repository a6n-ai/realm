import type { Brand } from "@/src/lib/relay-embed.fns";

export type EmbedMode = "off" | "health" | "all";

const MODES: readonly string[] = ["off", "health", "all"];

export function embedMode(raw: string | undefined): EmbedMode {
  const mode = raw?.trim().toLowerCase() ?? "off";
  return MODES.includes(mode) ? (mode as EmbedMode) : "off";
}

/** Anything but a known mode means the old engine, so a typo in the setting can never switch a brand over. */
export function campaignsOnRelay(mode: string | undefined, brand: Brand): boolean {
  const m = embedMode(mode);
  return m === "all" || (m === "health" && brand === "health");
}

/** The dashboard picks a brand with `?site=`; the Relay side names the same two brands tiffin and health. */
export const brandOfSite = (site: string | null | undefined): Brand => (site === "healthgrab" ? "health" : "tiffin");

export const siteOfBrand = (brand: Brand): "tiffingrab" | "healthgrab" => (brand === "health" ? "healthgrab" : "tiffingrab");
