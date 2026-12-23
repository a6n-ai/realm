"use client";

import "@/lib/maps/worker";
import dynamic from "@/lib/web/dynamic";
import type { StaticMap as StaticMapType } from "@foundry/design-system";

// The design-system map imports maplibre-gl at module scope; SSR off keeps that chunk out of the Worker.
export const StaticMapClient = dynamic(
  () => import("@foundry/design-system").then((mod) => mod.StaticMap),
  { ssr: false },
) as typeof StaticMapType;
