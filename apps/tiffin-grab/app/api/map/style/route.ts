import { layers, namedFlavor } from "@protomaps/basemaps";
import { hasTiles, MAP_HEADERS } from "@/lib/maps/protomaps";
import { appOrigin } from "@/lib/runtime/env";

export const dynamic = "force-dynamic";

/** Used when our map file cannot be read: the basemap downgrades instead of the page showing an empty box. */
const OSM_FALLBACK = {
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

// Short, unlike the assets: the style embeds absolute URLs, and a bad one cached for a day
// could not be reached by any redeploy.
const STYLE_HEADERS = { ...MAP_HEADERS, "cache-control": "public, max-age=300, stale-while-revalidate=3600" };

export async function GET(): Promise<Response> {
  if (!(await hasTiles())) return Response.json(OSM_FALLBACK, { headers: { ...MAP_HEADERS, "cache-control": "no-store" } });

  // Absolute and not from request.url: MapLibre parses tile templates with `new URL()`, and behind
  // a proxy request.url can be the internal bind address.
  const origin = appOrigin();
  return Response.json(
    {
      version: 8,
      glyphs: `${origin}/api/map/glyphs/{fontstack}/{range}.pbf`,
      // MapLibre appends .json/.png/@2x.png to the sprite base itself.
      sprite: `${origin}/api/map/sprites/sprites`,
      sources: {
        protomaps: {
          type: "vector",
          tiles: [`${origin}/api/map/tiles/{z}/{x}/{y}`],
          maxzoom: 15,
          attribution: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org">OpenStreetMap</a>',
        },
      },
      layers: layers("protomaps", namedFlavor("light"), { lang: "en" }),
    },
    { headers: STYLE_HEADERS },
  );
}
