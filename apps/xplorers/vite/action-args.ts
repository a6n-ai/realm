import { isRedirect } from "@tanstack/react-router";

/** The wire format of a bridged action call (see server-actions.ts). Runs in the browser and in the Worker. */
const ARGS = "__action_args";
const FORM_SLOT = "__action_form";

const bad = () => new Error("not a list of action arguments");

export function packActionArgs(args: unknown[]): unknown[] | FormData {
  const forms = args.filter((a) => a instanceof FormData);
  if (forms.length === 0) return args;
  if (forms.length > 1) throw new Error("an action can take only one FormData argument");
  const wire = new FormData();
  for (const [key, value] of forms[0] as FormData) wire.append(key, value);
  wire.append(ARGS, JSON.stringify(args.map((a) => (a instanceof FormData ? { [FORM_SLOT]: true } : (a ?? null)))));
  return wire;
}

export function unpackActionArgs(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!(raw instanceof FormData)) throw bad();
  const list: unknown = JSON.parse(String(raw.get(ARGS) ?? "null"));
  if (!Array.isArray(list)) throw bad();
  const form = new FormData();
  for (const [key, value] of raw) if (key !== ARGS) form.append(key, value);
  return list.map((a) => (a && typeof a === "object" && FORM_SLOT in a ? form : a));
}

/** What a bridged server function returns: the action's own result, and whether it revalidated anything. */
type Envelope<T> = { value: T; revalidated: boolean };

/** Server: runs the action under the tracker src/server.ts installs. */
export async function track<T>(fn: () => Promise<T>): Promise<Envelope<T>> {
  const tracker = (globalThis as { __xpTrackActions?: <U>(f: () => Promise<U>) => Promise<Envelope<U>> }).__xpTrackActions;
  return tracker ? tracker(fn) : { value: await fn(), revalidated: false };
}

type PageRouter = { invalidate(): Promise<unknown>; resolveRedirect(e: unknown): { options: unknown }; navigate(options: unknown): Promise<unknown> };
const pageRouter = () => (globalThis as { __xpRouter?: PageRouter }).__xpRouter;

/**
 * Browser: does for a bridged action what Next did for a server action. A revalidating call reloads the route's data
 * before the caller gets the result; a redirect() thrown by the action reloads and goes there.
 */
export async function settle<T>(call: Promise<Envelope<T>>): Promise<T> {
  let answer: Envelope<T>;
  try {
    answer = await call;
  } catch (error) {
    const router = pageRouter();
    if (!router || !isRedirect(error)) throw error;
    await router.invalidate();
    await router.navigate(router.resolveRedirect(error).options);
    return undefined as T;
  }
  if (answer.revalidated) await pageRouter()?.invalidate();
  return answer.value;
}
