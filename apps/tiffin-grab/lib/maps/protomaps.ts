import { createLogger } from "@foundry/commons/logger";
import { EtagMismatch, PMTiles, ResolvedValueCache, type Source } from "pmtiles";
import { cfEnv, type MapsBucket } from "@/lib/runtime/cf-env";

const log = createLogger("maps");

const TILESET = "ontario-south.pmtiles";

export const MAP_FONTS = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic", "Noto Sans Devanagari Regular v1"];

export const MAP_HEADERS = {
  "cache-control": "public, max-age=86400, stale-while-revalidate=604800",
  // The style carries app-host URLs and is also loaded by pages on the apex.
  "access-control-allow-origin": "*",
};

export function mapsBucket(): MapsBucket | null {
  try {
    return cfEnv().MAPS ?? null;
  } catch {
    return null; // next dev and tests have no Cloudflare context
  }
}

export function r2Source(key: string, bucket: () => MapsBucket | null = mapsBucket): Source {
  return {
    getKey: () => key,
    getBytes: async (offset, length, _signal, etag) => {
      const object = await bucket()?.get(key, { range: { offset, length } });
      if (!object) throw new Error(`map file missing: ${key}`);
      // A replaced file makes cached directory offsets wrong; this makes pmtiles reload them.
      if (etag && object.etag !== etag) throw new EtagMismatch();
      return { data: await object.arrayBuffer(), etag: object.etag };
    },
  };
}

// ResolvedValueCache, never the default SharedPromiseCache: on Workers a promise started by one
// request and awaited by another can hang forever.
const tileset = new PMTiles(r2Source(TILESET), new ResolvedValueCache());

export async function tile(z: number, x: number, y: number): Promise<ArrayBuffer | null> {
  return (await tileset.getZxy(z, x, y))?.data ?? null;
}

export async function hasTiles(): Promise<boolean> {
  try {
    await tileset.getHeader();
    return true;
  } catch (e) {
    log.error({ err: (e as Error).message }, "map file unreadable");
    return false;
  }
}

export async function asset(key: string, contentType: string): Promise<Response> {
  try {
    const object = await mapsBucket()?.get(key);
    if (!object) return new Response("Not found", { status: 404 });
    return new Response(await object.arrayBuffer(), { headers: { ...MAP_HEADERS, "content-type": contentType } });
  } catch (e) {
    log.error({ key, err: (e as Error).message }, "map asset failed");
    return new Response("Map asset unavailable", { status: 502 });
  }
}
