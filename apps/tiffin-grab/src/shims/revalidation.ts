// Server only. A bridged action calling revalidatePath tells the browser to reload the page's data, as Next did itself.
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
