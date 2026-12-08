import { isLocalDb } from "./is-local-db";

// Callers wipe and reseed what this returns, so a developer's own local database must not pass.
export function assertDisposableDb(url: string | undefined): string {
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!isLocalDb(url)) throw new Error("DATABASE_URL must point at a local database");
  if (!/_(ci|baseline)$/.test(new URL(url).pathname)) {
    throw new Error("DATABASE_URL must name a disposable database, ending _ci or _baseline");
  }
  return url;
}
