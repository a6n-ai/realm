/** Seed scripts run against the local D1 that `wrangler dev` and `vite dev` use (.wrangler/state). Never remote. */
import { getPlatformProxy } from "wrangler";
import { bindDb, createDb } from "./client";

export async function runLocal(main: () => Promise<void>): Promise<void> {
  // D1_PERSIST_DIR matches `wrangler --persist-to`, which stores under its v3 folder.
  const dir = process.env.D1_PERSIST_DIR;
  const proxy = await getPlatformProxy({
    configPath: "wrangler.production.jsonc",
    remoteBindings: false,
    persist: dir ? { path: `${dir}/v3` } : true,
  });
  bindDb(createDb(proxy.env.DB));
  try {
    await main();
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    await proxy.dispose();
  }
}
