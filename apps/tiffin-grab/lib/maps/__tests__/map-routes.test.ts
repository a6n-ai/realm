import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as glyphs } from "@/app/api/map/glyphs/[fontstack]/[range]/route";
import { GET as sprite } from "@/app/api/map/sprites/[file]/route";
import { GET as style } from "@/app/api/map/style/route";
import { GET as tileRoute } from "@/app/api/map/tiles/[z]/[x]/[y]/route";

const maps = vi.hoisted(() => ({ tile: vi.fn(), hasTiles: vi.fn(), asset: vi.fn() }));
vi.mock("@/lib/maps/protomaps", async (original) => ({ ...(await original<object>()), ...maps }));

const req = new Request("http://localhost/api/map");
const tileAt = (z: string, x: string, y: string) => tileRoute(req, { params: Promise.resolve({ z, x, y }) });

beforeEach(() => {
  vi.resetAllMocks();
  maps.asset.mockResolvedValue(new Response("ok"));
});

describe("tiles", () => {
  it("serves a vector tile any site may load", async () => {
    maps.tile.mockResolvedValue(new ArrayBuffer(4));
    const res = await tileAt("10", "285", "373");
    expect(res.status).toBe(200);
    // Cloudflare compresses this type; it sends application/vnd.mapbox-vector-tile uncompressed.
    expect(res.headers.get("content-type")).toBe("application/x-protobuf");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(maps.tile).toHaveBeenCalledWith(10, 285, 373);
  });

  it("answers 204 for a tile outside the area we hold", async () => {
    maps.tile.mockResolvedValue(null);
    expect((await tileAt("10", "1", "1")).status).toBe(204);
  });

  it("rejects coordinates that do not exist", async () => {
    expect((await tileAt("3", "8", "0")).status).toBe(400);
    expect(maps.tile).not.toHaveBeenCalled();
  });

  it("answers 502, not 500, when the file cannot be read", async () => {
    maps.tile.mockRejectedValue(new Error("boom"));
    expect((await tileAt("10", "285", "373")).status).toBe(502);
  });
});

describe("style", () => {
  it("points every asset at this app", async () => {
    maps.hasTiles.mockResolvedValue(true);
    const body = await (await style()).json();
    expect(body.sources.protomaps.maxzoom).toBe(15);
    expect(body.sources.protomaps.tiles[0]).toMatch(/^https?:\/\/.+\/api\/map\/tiles\/\{z\}\/\{x\}\/\{y\}$/);
    expect(body.glyphs).toMatch(/\/api\/map\/glyphs\/\{fontstack\}\/\{range\}\.pbf$/);
    expect(body.sprite).toMatch(/\/api\/map\/sprites\/sprites$/);
    expect(body.sources.protomaps.attribution).toContain("openstreetmap.org");
    expect(body.layers.length).toBeGreaterThan(10);
  });

  it("falls back to OpenStreetMap when we have no tiles", async () => {
    maps.hasTiles.mockResolvedValue(false);
    const res = await style();
    expect(Object.keys((await res.json()).sources)).toEqual(["osm"]);
    // Never stored: one failed read would otherwise serve the fallback to everyone from the edge.
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("sprites and glyphs", () => {
  it("maps the sprite name onto the uploaded sheet", async () => {
    await sprite(req, { params: Promise.resolve({ file: "sprites@2x.png" }) });
    expect(maps.asset).toHaveBeenCalledWith("sprites/v4/light@2x.png", "image/png");
  });

  it("refuses any other sprite file", async () => {
    expect((await sprite(req, { params: Promise.resolve({ file: "../x.json" }) })).status).toBe(404);
    expect(maps.asset).not.toHaveBeenCalled();
  });

  const glyph = (fontstack: string, range: string) => glyphs(req, { params: Promise.resolve({ fontstack, range }) });

  it("serves the first font of a stack", async () => {
    await glyph("Noto%20Sans%20Regular,Arial", "0-255.pbf");
    expect(maps.asset).toHaveBeenCalledWith("fonts/Noto Sans Regular/0-255.pbf", "application/x-protobuf");
  });

  it("refuses fonts we do not hold and bad ranges", async () => {
    expect((await glyph("..%2F..", "0-255.pbf")).status).toBe(404);
    expect((await glyph("Noto%20Sans%20Regular", "x.pbf")).status).toBe(400);
    expect((await glyph("%E0%A4%A", "0-255.pbf")).status).toBe(404);
    expect(maps.asset).not.toHaveBeenCalled();
  });
});
