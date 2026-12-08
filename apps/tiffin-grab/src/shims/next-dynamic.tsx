// Replaces `next/dynamic` in the TanStack build (alias in vite.config.mts; deleted in the final phase).
import { type ComponentType, lazy, Suspense, useEffect, useState } from "react";

type Loaded<P> = ComponentType<P> | { default: ComponentType<P> };
type Options = { ssr?: boolean; loading?: ComponentType<object> };

export default function dynamic<P extends object>(loader: () => Promise<Loaded<P>>, options: Options = {}): ComponentType<P> {
  const Lazy = lazy(async () => {
    const m = await loader();
    return { default: "default" in m ? m.default : (m as ComponentType<P>) };
  });
  const Loading = options.loading;
  return function Dynamic(props: P) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    if (options.ssr === false && !mounted) return Loading ? <Loading /> : null;
    return (
      <Suspense fallback={Loading ? <Loading /> : null}>
        <Lazy {...(props as P & object)} />
      </Suspense>
    );
  };
}
