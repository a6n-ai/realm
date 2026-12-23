export const C = {
  paper: "var(--paper)",
  ink: "var(--ink)",
  muted: "var(--muted)",
  blush: "var(--blush)",
  field: "var(--field)",
  sindoor: "var(--sindoor)",
  marigold: "var(--marigold)",
  onRed: "var(--on-red)",
  plum: "#2a1420",
} as const;

export const FONT = {
  display: 'Gloock, serif',
  hindi: '"Tiro Devanagari Hindi", serif',
  mono: "ui-monospace, monospace",
} as const;

export const PAD = "clamp(20px, 4vw, 56px)";
export const SECTION_PAD = `clamp(56px, 7vw, 96px) ${PAD}`;
export const RULE = `1.5px solid ${C.ink}`;

export const stripe = (a: string, b: string) => `repeating-linear-gradient(135deg, ${a} 0 10px, ${b} 10px 20px)`;
export const SAND = stripe("#e9dcc6", "#efe4d2");
export const BLUSH = stripe("#f0d2d0", "#f5dfdd");
export const GOLD = stripe("#f3d9a6", "#f6e3bd");

export const GIFT_TAG = "polygon(18% 0, 82% 0, 100% 11%, 100% 100%, 0 100%, 0 11%)";
