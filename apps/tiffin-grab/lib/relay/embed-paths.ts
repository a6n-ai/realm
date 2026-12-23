import type { Brand } from "@/src/lib/relay-embed.fns";
import { siteOfBrand } from "./embed-flag";

type Screen = { kind: "list" } | { kind: "view"; id: string } | { kind: "form"; id?: string };

const BASE = "/dashboard/notifications/campaigns";

/** Every screen carries `?site=` for HealthGrab, or the next page would mint the wrong brand's token. */
export function relayPath(brand: Brand, screen: Screen): string {
  const query = new URLSearchParams();
  if (brand === "health") query.set("site", siteOfBrand(brand));
  if (screen.kind === "form" && screen.id) query.set("edit", screen.id);
  const path = screen.kind === "list" ? BASE : screen.kind === "view" ? `${BASE}/${encodeURIComponent(screen.id)}` : `${BASE}/new`;
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}
