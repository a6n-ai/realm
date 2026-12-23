"use client";

import dynamic from "@/lib/web/dynamic";

// Client-side only to keep ~80KB of stage-kit CSS off first paint; the placeholder holds the 340 x 715 box.
const Placeholder = () => <div aria-hidden style={{ width: "100%", maxWidth: 340, aspectRatio: "340 / 715", margin: "0 auto" }} />;

export const LazyPauseDemo = dynamic(() => import("./pause-demo").then((m) => m.PauseDemo), { ssr: false, loading: Placeholder });
export const LazyMenuPickDemo = dynamic(() => import("./menu-pick-demo").then((m) => m.MenuPickDemo), { ssr: false, loading: Placeholder });
export const LazyReferDemo = dynamic(() => import("./refer-demo").then((m) => m.ReferDemo), { ssr: false, loading: Placeholder });
