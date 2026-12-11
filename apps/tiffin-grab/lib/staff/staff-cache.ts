import { configCache } from "@/lib/cache";

// Apart from assignable-staff so user writes can evict it without importing the auth modules.
// Every users write that can change role, status, name or system flag evicts it (see users.service and the Better Auth user hooks).
export const staffCache = configCache("assignable-staff");

export async function invalidateAssignableStaff(): Promise<void> {
  await staffCache.evictAll();
}
