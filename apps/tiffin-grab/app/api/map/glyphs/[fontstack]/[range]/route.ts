import { asset, MAP_FONTS } from "@/lib/maps/protomaps";

export const dynamic = "force-dynamic";

/** MapLibre requests ranges as `0-255.pbf`. */
const RANGE = /^\d{1,6}-\d{1,6}\.pbf$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ fontstack: string; range: string }> },
): Promise<Response> {
  const { fontstack, range } = await params;
  if (!RANGE.test(range)) return new Response("Bad glyph range", { status: 400 });

  // The stack arrives percent-encoded and comma-joined; only fonts we uploaded reach the bucket.
  let font: string | undefined;
  try {
    font = decodeURIComponent(fontstack).split(",")[0];
  } catch {
    font = undefined;
  }
  if (!font || !MAP_FONTS.includes(font)) return new Response("Unknown font", { status: 404 });
  return asset(`fonts/${font}/${range}`, "application/x-protobuf");
}
