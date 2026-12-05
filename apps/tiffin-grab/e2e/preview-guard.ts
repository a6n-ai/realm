import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// OpenNext bakes every .env, .env.local and .env.production file from the app and the repo root into the
// build, and the Worker reads them for any key .dev.vars does not set. A build made next to a developer's
// .env.local would carry real provider keys into the preview.
export function assertPreviewReady(root: string): void {
  if (!existsSync(join(root, ".dev.vars"))) {
    throw new Error("E2E_PREVIEW needs .dev.vars (see e2e/README.md); without it the production BETTER_AUTH_URL applies");
  }
  const file = join(root, ".open-next/cloudflare/next-env.mjs");
  if (!existsSync(file)) throw new Error("E2E_PREVIEW needs a build: run pnpm cf:build first");
  const match = /export const production = (\{.*\});/.exec(readFileSync(file, "utf8"));
  const keys = match ? Object.keys(JSON.parse(match[1]!)) : ["next-env.mjs could not be read"];
  if (keys.length) {
    throw new Error(
      `The build embeds values from .env files (${keys.join(", ")}). Build in a checkout without .env, .env.local or .env.production*.`,
    );
  }
}
