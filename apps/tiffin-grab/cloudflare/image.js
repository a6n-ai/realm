// /_next/image for both Workers. The Next one lets OpenNext resize (cloudflare/worker.js); the TanStack one resizes
// here (src/server.ts). Both keep the answer in the edge cache.

/** Next's default device and image sizes: the only widths made, so the transforms stay countable. */
export const WIDTHS = [32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
export const QUALITY = 75;
// next.config.ts images.localPatterns, plus the TanStack build's own hashed files.
const ROOTS = ["/landing/", "/api/files/", "/assets/"];
const RESIZABLE = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

/** The address when it is one of ours that may be resized: a listed folder, no query (a signed file stays on its own
 *  address) and nothing that could climb out. */
export function localSource(src) {
  // URL parsing drops tabs and line breaks, so a climb written with one would pass the dot-segment check.
  if (/[?#\\\u0000-\u001f]|%2f|%5c|(^|\/)(\.|%2e){1,2}(\/|$)/i.test(src)) return null;
  return ROOTS.some((root) => src.startsWith(root)) ? src : null;
}

/** `app` answers a stored file's address; it is asked with no cookie, so only a public file can be resized. */
export async function resizeImage(request, env, app) {
  const query = new URL(request.url).searchParams;
  const src = localSource(query.get("url") ?? "");
  const width = Number(query.get("w"));
  if (!src || !WIDTHS.includes(width) || query.get("q") !== String(QUALITY)) return new Response("Bad image request", { status: 400 });
  const ask = new Request(new URL(src, request.url));
  const source = await (src.startsWith("/api/") ? app(ask) : env.ASSETS.fetch(ask));
  if (source.status !== 200) return new Response("No such image", { status: source.status >= 400 ? source.status : 404 });
  const type = (source.headers.get("content-type") ?? "").split(";")[0];
  if (type === "image/gif") return source; // resizing would drop the animation
  if (!RESIZABLE.has(type)) return new Response("Not a picture", { status: 400 });
  const format = (request.headers.get("accept") ?? "").includes("image/webp") ? "image/webp" : type;
  const made = await env.IMAGES.input(source.body).transform({ width, fit: "scale-down" }).output({ format, quality: QUALITY });
  return made.response();
}

// OpenNext's image route sends no Cache-Control, so every visit re-ran the Images transform.
export async function cachedImage(request, ctx, render, cache = caches.default) {
  const accept = request.headers.get("accept") || "";
  const fmt = accept.includes("image/avif") ? "avif" : accept.includes("image/webp") ? "webp" : "orig";
  // Only the three values the resize reads make the key, so added or reordered parameters hit the same copy.
  const asked = new URL(request.url);
  const picture = new URLSearchParams([["url", asked.searchParams.get("url") ?? ""], ["w", asked.searchParams.get("w") ?? ""], ["q", asked.searchParams.get("q") ?? ""], ["_fmt", fmt]]);
  const key = new Request(`${asked.origin}${asked.pathname}?${picture}`, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await render();
  // A front-door cookie on the answer belongs to this visitor, not to every one who asks for the picture.
  if (res.status !== 200 || res.headers.has("set-cookie")) return res;
  const out = new Response(res.body, res);
  out.headers.set("cache-control", "public, max-age=31536000, immutable");
  ctx.waitUntil(cache.put(key, out.clone()));
  // Browsers and any shared cache in between must also key on Accept.
  out.headers.set("vary", "accept");
  return out;
}
