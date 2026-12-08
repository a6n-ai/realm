// Server only (imported by src/server.ts). A bridged action that calls revalidatePath tells the browser to reload the
// page's data: Next did that itself. One flag per call, carried through the action's async work.
import { AsyncLocalStorage } from "node:async_hooks";

const calls = new AsyncLocalStorage<{ revalidated: boolean }>();
const g = globalThis as { __tgMarkRevalidated?: () => void };

g.__tgMarkRevalidated = () => {
  const call = calls.getStore();
  if (call) call.revalidated = true;
};

export async function trackRevalidation<T>(fn: () => Promise<T>): Promise<{ value: T; revalidated: boolean }> {
  const call = { revalidated: false };
  const value = await calls.run(call, fn);
  return { value, revalidated: call.revalidated };
}
