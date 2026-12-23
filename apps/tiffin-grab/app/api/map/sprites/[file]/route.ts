import { asset } from "@/lib/maps/protomaps";

export const dynamic = "force-dynamic";

/** MapLibre appends .json / .png / @2x.png to the sprite base — nothing else is
 *  a legitimate request, so the allowlist doubles as input validation. */
const ALLOWED = new Set(["sprites.json", "sprites.png", "sprites@2x.json", "sprites@2x.png"]);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await params;
  if (!ALLOWED.has(file)) return new Response("Unknown sprite", { status: 404 });
  return asset(file.replace("sprites", "sprites/v4/light"), file.endsWith(".json") ? "application/json" : "image/png");
}
