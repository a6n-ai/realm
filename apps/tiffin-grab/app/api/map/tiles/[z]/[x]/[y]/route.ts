import { createLogger } from "@foundry/commons/logger";
import { MAP_HEADERS, tile } from "@/lib/maps/protomaps";
import { isValidTile } from "@/lib/maps/tile-bounds";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ z: string; x: string; y: string }> },
): Promise<Response> {
  const { z, x, y } = await params;
  if (!isValidTile(z, x, y)) {
    return new Response("Bad tile coordinates", { status: 400 });
  }

  try {
    const bytes = await tile(Number(z), Number(x), Number(y));
    // Outside the area we hold: an empty tile, so the map keeps working.
    if (!bytes) return new Response(null, { status: 204, headers: MAP_HEADERS });
    // x-protobuf, not the vector-tile type: Cloudflare compresses only the former.
    return new Response(bytes, { headers: { ...MAP_HEADERS, "content-type": "application/x-protobuf" } });
  } catch (e) {
    createLogger("maps").error({ z, x, y, err: (e as Error).message }, "tile request failed");
    return new Response("Tile unavailable", { status: 502 });
  }
}
