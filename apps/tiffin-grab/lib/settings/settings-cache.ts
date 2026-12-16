import { configCache } from "@/lib/cache";

// app_settings is a single global row read on hot paths (cutoff calc, every
// inbound inquiry's owner resolution) and written only by admins. Cache it;
// every write evicts. 60s TTL bounds cross-isolate staleness (each Worker
// isolate holds its own L1 copy). Its own module so D1 code can evict it
// without importing the Postgres client.
export const settingsCache = configCache("app-settings");
