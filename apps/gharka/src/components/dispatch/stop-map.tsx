import type { MapLibreMap, Marker, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// MapLibre looks for its worker beside its own chunk, where the bundler never puts it.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useRef, useState } from "react";
import { boundsOf, type Pin } from "./map-pins";

// The style Caravan's own map serves today. Its map address answers only its own pages, so it is repeated here.
const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
  },
  layers: [{ id: "osm", type: "raster", source: "osm" }],
};
const UAE = { center: [54.9, 24.7] as [number, number], zoom: 7 };

export function StopMap({ pins, selected, onSelect }: { pins: Pin[]; selected: string | null; onSelect: (key: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<string, Marker>());
  const choose = useRef(onSelect);
  choose.current = onSelect;
  const [failed, setFailed] = useState(false);
  const [lib, setLib] = useState<{ ml: typeof import("maplibre-gl"); map: MapLibreMap } | null>(null);
  // Only a changed set of pins rebuilds the markers and moves the view, not every render.
  const shape = pins.map((p) => `${p.key}:${p.stops.length}:${p.doubtful}`).join("|");
  const places = pins.map((p) => p.key).join("|");

  useEffect(() => {
    // Lets the bundler leave MapLibre out of the Worker build.
    if (import.meta.env.SSR) return;
    let gone = false;
    let made: MapLibreMap | null = null;
    void import("maplibre-gl")
      .then((ml) => {
        if (gone || !box.current) return;
        ml.setWorkerUrl(workerUrl);
        // A wheel or one finger scrolls the page; zooming takes Ctrl or ⌘, or two fingers.
        made = new ml.MapLibreMap({ container: box.current, style: STYLE, cooperativeGestures: true, ...UAE });
        made.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
        made.addControl(new ml.FullscreenControl(), "top-right");
        setLib({ ml, map: made });
      })
      .catch((err) => {
        console.error("map failed", err);
        if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
      made?.remove();
    };
  }, []);

  useEffect(() => {
    if (!lib) return;
    const made = markers.current;
    for (const p of pins) {
      const el = document.createElement("button");
      el.type = "button";
      const n = p.stops.length;
      el.setAttribute("aria-label", `${n} ${n === 1 ? "delivery" : "deliveries"}${p.doubtful ? ", place not certain" : ""}: ${p.stops.map((s) => s.customerName).join(", ")}`);
      el.className = `flex size-7 cursor-pointer items-center justify-center rounded-full border-2 border-background text-xs font-semibold tabular-nums shadow-md outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:z-10 aria-pressed:ring-2 aria-pressed:ring-foreground ${p.doubtful ? "bg-warning text-warning-foreground" : "bg-brand text-brand-foreground"}`;
      el.textContent = String(n);
      el.addEventListener("click", () => choose.current(p.key));
      made.set(p.key, new lib.ml.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(lib.map));
    }
    return () => {
      for (const m of made.values()) m.remove();
      made.clear();
    };
  }, [lib, shape]);

  useEffect(() => {
    const bounds = lib && boundsOf(pins);
    if (bounds) lib.map.fitBounds(bounds, { padding: 56, maxZoom: 15, duration: 0 });
  }, [lib, places]);

  useEffect(() => {
    for (const [key, m] of markers.current) m.getElement().setAttribute("aria-pressed", String(key === selected));
  }, [lib, shape, selected]);

  if (failed) return <p className="p-4 text-sm text-muted-foreground">The map could not open in this browser. Routes lists the same stops.</p>;
  return <div ref={box} className="size-full" />;
}
