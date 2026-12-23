import { layers, namedFlavor } from "@protomaps/basemaps";
import { EtagMismatch } from "pmtiles";
import { describe, expect, it, vi } from "vitest";
import { asset, MAP_FONTS, mapsBucket, r2Source } from "../protomaps";

const object = (etag = "v1") => ({ etag, arrayBuffer: async () => new ArrayBuffer(10) });

describe("r2Source", () => {
  it("reads exactly the requested byte range, from the bucket of the current request", async () => {
    const get = vi.fn(async () => object());
    const res = await r2Source("a.pmtiles", () => ({ get })).getBytes(100, 10);
    expect(get).toHaveBeenCalledWith("a.pmtiles", { range: { offset: 100, length: 10 } });
    expect(res.data.byteLength).toBe(10);
    expect(res.etag).toBe("v1");
  });

  it("tells pmtiles to drop its cache when the file was replaced", async () => {
    const src = r2Source("a.pmtiles", () => ({ get: async () => object("v2") }));
    await expect(src.getBytes(0, 10, undefined, "v1")).rejects.toBeInstanceOf(EtagMismatch);
  });

  it("fails clearly when the file is not there", async () => {
    const src = r2Source("a.pmtiles", () => ({ get: async () => null }));
    await expect(src.getBytes(0, 10)).rejects.toThrow("a.pmtiles");
  });
});

describe("off Workers", () => {
  it("has no bucket", () => expect(mapsBucket()).toBeNull());
  it("answers 404, not 500, for an asset", async () => {
    expect((await asset("nope", "image/png")).status).toBe(404);
  });
});

it("every font in the style is one we upload", () => {
  const style = JSON.stringify(layers("protomaps", namedFlavor("light"), { lang: "en" }));
  const used = new Set(style.match(/Noto Sans [A-Za-z ]*(Regular|Medium|Italic|Bold)( v\d)?/g));
  expect(used.size).toBeGreaterThan(0);
  for (const font of used) expect(MAP_FONTS).toContain(font);
});
