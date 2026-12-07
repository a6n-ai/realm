import type { PlanType } from "@/db/schema/enums";
import { BRANDS, siteForPlanType } from "@/lib/brand";

export const WASH_CAP_MS = 3000;
const GROW_MS = 360;
const FADE_MS = 220;

// Module state and a node on <body>: the wash has to outlive the form or route that started it.
let wash: { node: HTMLElement; target: PlanType; at: number; timers: number[]; watch?: MutationObserver; fading?: boolean } | null = null;

export function cancelWash() {
  if (!wash) return;
  wash.timers.forEach(clearTimeout);
  wash.watch?.disconnect();
  wash.node.remove();
  wash = null;
}

// Removal runs on a timer, not on the animation's finish event, so a hidden tab cannot strand the wash.
function fade() {
  if (!wash || wash.fading) return;
  wash.fading = true;
  wash.watch?.disconnect();
  if (!wash.node.animate) return cancelWash();
  wash.node.animate({ opacity: [1, 0] }, { duration: FADE_MS, fill: "forwards" });
  wash.timers.push(window.setTimeout(cancelWash, FADE_MS));
}

export function startWash(target: PlanType, from: Pick<Element, "getBoundingClientRect">) {
  cancelWash();
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = from.getBoundingClientRect();
  const size = 2 * Math.hypot(window.innerWidth, window.innerHeight);
  const node = document.createElement("div");
  node.dataset.modeWash = target;
  node.setAttribute("aria-hidden", "true");
  // z-index 30 is under the z-40 top bars, so the thumb stays in sight while the colour spreads from it.
  Object.assign(node.style, {
    position: "fixed",
    zIndex: "30",
    pointerEvents: "none",
    borderRadius: "50%",
    width: `${size}px`,
    height: `${size}px`,
    left: `${box.left + box.width / 2 - size / 2}px`,
    top: `${box.top + box.height / 2 - size / 2}px`,
    background: BRANDS[siteForPlanType(target)].accent,
  });
  document.body.append(node);
  node.animate?.({ transform: ["scale(0)", "scale(1)"] }, { duration: GROW_MS, easing: "cubic-bezier(0.22,1,0.36,1)" });
  // Date.now() runs in a tap handler, never in render: it times the rest of the grow.
  wash = { node, target, at: Date.now(), timers: [window.setTimeout(fade, WASH_CAP_MS)] };
}

/** The page now shows `mode`: fade the wash that was heading there, after it has finished growing. */
export function endWash(mode: PlanType) {
  if (!wash || wash.target !== mode) return;
  const run = wash;
  // On /me the colours follow the shell's data-mode, which can lag the switch by one server refresh.
  const painted = () => {
    const shell = document.querySelector<HTMLElement>(".customer-app[data-mode]");
    return !shell || shell.dataset.mode === mode;
  };
  const done = () => {
    run.watch?.disconnect();
    const left = typeof run.node.animate === "function" ? run.at + GROW_MS - Date.now() : 0;
    if (left > 0) run.timers.push(window.setTimeout(fade, left));
    else fade();
  };
  if (painted()) return done();
  run.watch ??= new MutationObserver(() => { if (painted()) done(); });
  run.watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-mode"] });
}
