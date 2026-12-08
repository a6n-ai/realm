import type { PlanType } from "@/db/schema/enums";
import { BRANDS, siteForPlanType } from "@/lib/brand";

export const WASH_CAP_MS = 3000;
/** The shortest time the wash stays up from the tap, so the message can be read. */
export const WASH_HOLD_MS = 1200;
const GROW_MS = 360;
const FADE_MS = 220;
const EASE = "cubic-bezier(0.22,1,0.36,1)";

// Lucide "leaf" and "utensils": the wash is plain DOM, so it cannot render the React icons.
const MOMENT: Record<PlanType, { text: string; icon: string }> = {
  healthy: { text: "Healthy mode activated", icon: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>' },
  tiffin: { text: "Indian mode activated", icon: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>' },
};

function element(styles: Partial<CSSStyleDeclaration>, ...children: Node[]) {
  const node = document.createElement("div");
  Object.assign(node.style, styles);
  node.append(...children);
  return node;
}

// Health wears its website palette (globals.css); Indian wears its brand accent around white.
const colours = (target: PlanType) => {
  if (target === "healthy") return { field: "var(--hg-field)", disc: "var(--hg-deep)", icon: "var(--hg-field)", ripple: "var(--hg-deep)", words: "var(--hg-ink)" };
  const accent = BRANDS[siteForPlanType(target)].accent;
  return { field: accent, disc: "#fff", icon: accent, ripple: "#fff", words: "#1c1917" };
};

/** The icon, its ripple and the words in the middle of the screen. Each rises in, with no overshoot. */
function moment(target: PlanType, c: ReturnType<typeof colours>) {
  const disc = element({ position: "relative", display: "grid", placeItems: "center", width: "88px", height: "88px", borderRadius: "50%", background: c.disc, color: c.icon });
  disc.innerHTML = `<svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${MOMENT[target].icon}</svg>`;
  const ripple = element({ position: "absolute", inset: "0", borderRadius: "50%", border: `3px solid ${c.ripple}`, opacity: "0" });
  disc.append(ripple);
  const words = element({ padding: "10px 18px", borderRadius: "999px", background: "#fff", color: c.words, fontSize: "18px", fontWeight: "700", textAlign: "center" }, document.createTextNode(MOMENT[target].text));
  const box = element({ position: "absolute", inset: "0", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "20px", padding: "24px" }, disc, words);

  const rise = (node: Element, from: string, delay: number) => node.animate?.({ opacity: [0, 1], transform: [from, "none"] }, { duration: 320, delay, easing: EASE, fill: "backwards" });
  rise(disc, "scale(0.4) rotate(-30deg)", 120);
  rise(words, "translateY(16px)", 220);
  ripple.animate?.({ opacity: [0.9, 0], transform: ["scale(1)", "scale(2.4)"] }, { duration: 700, delay: 300, easing: EASE });
  return box;
}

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
  const c = colours(target);
  // z-index 30 is under the z-40 top bars, so the switch stays in sight and tappable; the rest takes the tap, so nothing hidden is pressed.
  const node = element({ position: "fixed", inset: "0", zIndex: "30", overflow: "hidden", pointerEvents: "auto" });
  node.dataset.modeWash = target;
  node.setAttribute("aria-hidden", "true");
  const circle = element({
    position: "absolute",
    borderRadius: "50%",
    width: `${size}px`,
    height: `${size}px`,
    left: `${box.left + box.width / 2 - size / 2}px`,
    top: `${box.top + box.height / 2 - size / 2}px`,
    background: c.field,
  });
  node.append(circle);
  document.body.append(node);
  circle.animate?.({ transform: ["scale(0)", "scale(1)"] }, { duration: GROW_MS, easing: EASE });
  node.append(moment(target, c));
  // Date.now() runs in a tap handler, never in render: it times the rest of the hold.
  wash = { node, target, at: Date.now(), timers: [window.setTimeout(fade, WASH_CAP_MS)] };
}

/** The page now shows `mode`: fade the wash that was heading there, once its message has been up long enough. */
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
    const left = typeof run.node.animate === "function" ? run.at + WASH_HOLD_MS - Date.now() : 0;
    if (left > 0) run.timers.push(window.setTimeout(fade, left));
    else fade();
  };
  if (painted()) return done();
  run.watch ??= new MutationObserver(() => { if (painted()) done(); });
  run.watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-mode"] });
}
