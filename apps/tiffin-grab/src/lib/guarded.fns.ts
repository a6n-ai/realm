import { createServerFn } from "@tanstack/react-start";
import { requirePagePermission } from "@/lib/auth/guards";

type Permission = Record<string, string[]>;
type Options<I> = { name: string; method?: "GET" | "POST"; validate?: (raw: unknown) => I };
export type GuardedEntry = { name: string; permission: Permission | "public"; reason?: string };

/** Every server function defined through this file; a test lists them. */
export const GUARDED_REGISTRY: GuardedEntry[] = [];

const passthrough = <I>(raw: unknown) => raw as I;

/** What callers see: TanStack cannot prove a generic handler's output is serializable and types it `unknown`, so the output type is restated. */
export type ServerCaller<I, O> = [I] extends [undefined] ? (opts?: { data?: undefined }) => Promise<O> : (opts: { data: I }) => Promise<O>;

/**
 * The only way to define a server function here. A server function is a public endpoint, so the permission is checked
 * before the handler runs, and a refusal means the handler (and its queries) never runs. `validate` runs first, in the
 * framework, and rejects bad input before either.
 */
export function guardedFn<I = undefined, O = unknown>(options: Options<I> & { permission: Permission }, handler: (input: I) => Promise<O>) {
  GUARDED_REGISTRY.push({ name: options.name, permission: options.permission });
  return createServerFn({ method: options.method ?? "GET" })
    .validator(options.validate ?? passthrough<I>)
    .handler((async ({ data }: { data: unknown }) => {
      await requirePagePermission(options.permission);
      return handler(data as I);
    }) as never) as unknown as ServerCaller<I, O>;
}

/** For the few functions that need no permission. The reason says why that is safe. */
export function publicFn<I = undefined, O = unknown>(options: Options<I> & { reason: string }, handler: (input: I) => Promise<O>) {
  if (!options.reason.trim()) throw new Error(`publicFn ${options.name} needs a reason`);
  GUARDED_REGISTRY.push({ name: options.name, permission: "public", reason: options.reason });
  return createServerFn({ method: options.method ?? "GET" })
    .validator(options.validate ?? passthrough<I>)
    .handler((async ({ data }: { data: unknown }) => handler(data as I)) as never) as unknown as ServerCaller<I, O>;
}
