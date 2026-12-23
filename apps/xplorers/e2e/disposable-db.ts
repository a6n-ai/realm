// The smoke run seeds into this database and the preview Worker writes to it: only a local database named *_e2e may be used.
export function assertE2eDb(url: string | undefined): string {
  if (!url) throw new Error("DATABASE_URL is not set");
  const u = new URL(url);
  if (!["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error("DATABASE_URL must point at a local database");
  if (!/_e2e$/.test(u.pathname)) throw new Error("DATABASE_URL must name a disposable database ending _e2e");
  return url;
}
