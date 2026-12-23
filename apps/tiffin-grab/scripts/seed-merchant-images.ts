/**
 * Puts the product photos on the Google Merchant Center listings, through the app's own API: it signs in as an
 * admin, uploads each picture once (the same endpoint as the Choose image button) and saves it on every size of
 * that dish. A size that already has an image is left alone.
 *
 *   TG_ADMIN_EMAIL=you@example.com TG_ADMIN_PASSWORD=... \
 *     pnpm exec tsx scripts/seed-merchant-images.ts --dir "<folder of <dish>.webp files>"          (shows the plan)
 *     pnpm exec tsx scripts/seed-merchant-images.ts --dir "<folder>" --apply                       (does it)
 *
 * Put TG_ADMIN_EMAIL and TG_ADMIN_PASSWORD (a site without a sign-in CAPTCHA) or TG_SESSION_COOKIE (your signed-in browser's
 * Cookie header) in apps/tiffin-grab/.env.seed.local (git ignores it), or set them in the environment. TG_BASE_URL defaults to https://app.tiffingrab.ca. The password is never read from an argument.
 * Afterwards press Sync now in Settings > Merchant Center: images reach Google at the next sync.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { seedPlan } from "../lib/google/merchant/image-seed";

// Values already in the environment win over the file.
try {
  process.loadEnvFile(join(import.meta.dirname, "..", ".env.seed.local"));
} catch {
  // No file: the variables must come from the environment.
}

const base = (process.env.TG_BASE_URL ?? "https://app.tiffingrab.ca").replace(/\/$/, "");
const email = process.env.TG_ADMIN_EMAIL;
const password = process.env.TG_ADMIN_PASSWORD;
const sessionCookie = process.env.TG_SESSION_COOKIE?.trim();
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const dir = arg("--dir") ?? process.env.TG_IMAGES_DIR;
const apply = process.argv.includes("--apply");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function signIn(): Promise<string> {
  const res = await fetch(`${base}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const why = (await res.json().catch(() => null)) as { code?: string } | null;
    if (why?.code === "MISSING_RESPONSE") fail("This site asks for a CAPTCHA at sign-in, which a script cannot answer. Sign in in your browser and put its Cookie header in TG_SESSION_COOKIE (see .env.seed.local).");
    fail(`Sign-in failed (${res.status}). Check TG_ADMIN_EMAIL and TG_ADMIN_PASSWORD, and that this account signs in with a password.`);
  }
  const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0]);
  if (cookies.length === 0) fail("Sign-in gave no session cookie.");
  return cookies.join("; ");
}

async function main() {
  if (!dir) fail('Pass --dir "<folder of <dish>.webp files>" or set TG_IMAGES_DIR.');
  if (!sessionCookie && (!email || !password)) fail("Fill in TG_SESSION_COOKIE, or TG_ADMIN_EMAIL and TG_ADMIN_PASSWORD, in apps/tiffin-grab/.env.seed.local.");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".webp"));
  const available = new Set(files.map((f) => f.replace(/\.webp$/, "")));
  console.log(`${base}: ${available.size} pictures in ${dir}`);

  const cookie = sessionCookie || (await signIn());
  const headers = { cookie, origin: base };
  const state = await fetch(`${base}/api/google-merchant/images`, { headers });
  if (!state.ok) fail(`Could not read the listings (${state.status}). Is the app on a version with the image route?`);
  const { sizes, images } = (await state.json()) as { sizes: string[]; images: Record<string, string> };

  const plan = seedPlan(sizes, images, available);
  console.log(`\n${sizes.length} sizes on sale:`);
  for (const [key, slug] of Object.entries(plan.set)) console.log(`  set     ${key}  <-  ${slug}`);
  for (const key of plan.kept) console.log(`  kept    ${key}  (already has an image)`);
  for (const key of plan.noPicture) console.log(`  skipped ${key}  (no picture is mapped to it)`);
  for (const key of plan.missingFile) console.log(`  skipped ${key}  (its picture is not in the folder)`);
  if (!apply) return console.log("\nNothing changed. Add --apply to upload and save.");

  const urls = new Map<string, string>();
  for (const slug of new Set(Object.values(plan.set))) {
    const form = new FormData();
    form.set("file", new Blob([await readFile(join(dir, `${slug}.webp`))], { type: "image/webp" }), `${slug}.webp`);
    form.set("prefix", "merchant");
    const up = await fetch(`${base}/api/files/upload`, { method: "POST", headers, body: form });
    if (!up.ok) fail(`Upload of ${slug} failed (${up.status}): ${await up.text()}`);
    const { url } = (await up.json()) as { url?: string };
    if (!url) fail(`Upload of ${slug} returned no URL.`);
    urls.set(slug, url);
    console.log(`uploaded ${slug} -> ${url}`);
  }
  let saved = 0;
  for (const [mealKey, slug] of Object.entries(plan.set)) {
    const res = await fetch(`${base}/api/google-merchant/images`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ mealKey, url: urls.get(slug) }) });
    if (!res.ok) console.error(`  could not save ${mealKey}: ${res.status} ${await res.text()}`);
    else saved++;
  }
  console.log(`\nSaved ${saved} of ${Object.keys(plan.set).length}. Now press Sync now in Settings > Merchant Center.`);
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
