import { requirePagePermission } from "@/lib/auth/guards";

/**
 * First line of every server function handler. A server function is a public endpoint, so the permission is checked
 * before the handler touches data. TanStack only strips server code from a server function written out in full,
 * so this is a call inside the handler, not a wrapper around it; src/__tests__/server-fns.test.ts enforces it.
 */
export async function guard(permission: Record<string, string[]>): Promise<void> {
  await requirePagePermission(permission);
}

/** For the few functions that need no permission: the reason says why that is safe. */
export function publicAccess(reason: string): void {
  if (!reason.trim()) throw new Error("publicAccess needs a reason");
}
