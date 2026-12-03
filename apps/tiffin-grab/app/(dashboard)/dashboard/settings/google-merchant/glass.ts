/**
 * Apple-style translucent material, for the two floating or functional layers on this page only: the sticky
 * next-step bar and the activity console. Every other surface stays a flat hairline card. A bright top edge
 * reads as light catching the glass; with reduced transparency or more contrast it becomes solid.
 */
export const GLASS =
  "bg-background/60 backdrop-blur-xl backdrop-saturate-150 border border-border/60 " +
  "shadow-[inset_0_1px_0_0_rgb(255_255_255/0.4),0_8px_30px_-12px_rgb(0_0_0/0.25)] " +
  "dark:shadow-[inset_0_1px_0_0_rgb(255_255_255/0.08),0_8px_30px_-12px_rgb(0_0_0/0.6)] " +
  "[@media(prefers-reduced-transparency:reduce)]:bg-background [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none " +
  "[@media(prefers-contrast:more)]:bg-background [@media(prefers-contrast:more)]:backdrop-blur-none";
