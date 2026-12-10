import type { ComponentProps, ReactNode } from "react";

// The herbs and chillies around the hero thali, drawn so they arrive with the page. Only the food is a photo.

const LEAF = "M0 0C14-10 15-34 0-52C-15-34-14-10 0 0Z";
const LOBED = "M0 0C-14-5-23-18-15-25C-20-35-8-43-3-34C-2-47 13-44 9-32C20-36 24-21 14-19C20-9 9-3 0 0Z";
const stem = { fill: "none", stroke: "var(--color-brand-soft)", strokeWidth: 3, strokeLinecap: "round" } as const;
const vein = { fill: "none", stroke: "var(--color-cream)", strokeWidth: 1, strokeLinecap: "round", opacity: 0.55 } as const;

function Art({ children, ...props }: ComponentProps<"svg"> & { children: ReactNode }) {
  return (
    <svg aria-hidden data-garnish {...props}>
      {children}
    </svg>
  );
}

function Leaf({ at, soft, d = LEAF }: { at: string; soft?: boolean; d?: string }) {
  return (
    <g transform={at}>
      <path d={d} fill={soft ? "var(--color-brand-soft)" : "var(--color-brand)"} />
      <path d={d === LEAF ? "M0-4V-43" : "M0-3L-2-28M-1-14L9-24M-1-17L-10-24"} {...vein} />
    </g>
  );
}

export const CurryLeaf = (props: ComponentProps<"svg">) => (
  <Art viewBox="-18-56 36 62" {...props}>
    <path d="M0 5V-4" {...stem} />
    <Leaf at="" />
  </Art>
);

export const CurrySprig = (props: ComponentProps<"svg">) => (
  <Art viewBox="0 0 100 150" {...props}>
    <path d="M44 148C50 108 52 70 60 22" {...stem} />
    <Leaf at="translate(60 24) rotate(8) scale(.8)" />
    <Leaf at="translate(57 40) rotate(-52) scale(.75)" soft />
    <Leaf at="translate(56 52) rotate(56) scale(.8)" />
    <Leaf at="translate(52 70) rotate(-58) scale(.85)" />
    <Leaf at="translate(52 84) rotate(62) scale(.8)" soft />
    <Leaf at="translate(49 102) rotate(-60) scale(.75)" soft />
    <Leaf at="translate(48 114) rotate(58) scale(.7)" />
  </Art>
);

export const Coriander = (props: ComponentProps<"svg">) => (
  <Art viewBox="0 0 120 140" {...props}>
    <path d="M58 138C60 108 60 82 62 50M60 98C50 86 40 80 32 74M60 86C72 76 82 72 90 62" {...stem} />
    <Leaf d={LOBED} at="translate(62 52) scale(1.05)" />
    <Leaf d={LOBED} at="translate(32 76) rotate(-50)" soft />
    <Leaf d={LOBED} at="translate(90 64) rotate(46) scale(.95)" />
    <Leaf d={LOBED} at="translate(59 100) rotate(-78) scale(.7)" />
    <Leaf d={LOBED} at="translate(60 92) rotate(80) scale(.7)" soft />
  </Art>
);

export const Chillies = (props: ComponentProps<"svg">) => (
  <Art viewBox="0 0 100 100" {...props}>
    <path d="M12 24C34 24 68 46 94 92C62 80 28 56 10 34C7 29 8 24 12 24Z" fill="var(--color-brand)" />
    <path d="M30 8C48 18 58 46 54 90C40 66 24 40 18 18C18 10 23 5 30 8Z" fill="var(--color-brand-soft)" />
    <path d="M12 28C8 22 3 21 2 14M24 10C22 6 24 3 28 1" {...stem} stroke="var(--color-ink)" />
    <path d="M18 31C36 36 60 52 78 76M27 16C38 28 48 48 50 70" {...vein} />
  </Art>
);

export const Steam = (props: ComponentProps<"svg">) => (
  <svg aria-hidden data-steam viewBox="0 0 48.75 120" preserveAspectRatio="none" fill="var(--color-brand-soft)" {...props}>
    <g opacity="0.55">
      <path d="M37.125 115.688C36 116.625 34.875 117.562 33.375 117.938C39.75 106.125 42.1875 90.5625 34.875 78.75L29.25 69.5625C25.6875 63.75 23.625 58.5 24 51.5625C24.1875 46.3125 25.875 41.625 28.3125 37.125C30.1875 34.125 32.25 31.3125 34.3125 28.3125L39.5625 20.8125C42.375 16.6875 43.3125 12 43.125 7.125L42.1875 0.75C43.5 3.375 44.0625 6 44.625 8.625C46.125 14.625 46.125 20.625 44.625 26.625C43.6875 30.375 42.1875 33.75 40.875 37.3125L37.875 45.5625C36.9375 48.9375 36.375 52.5 36.1875 56.0625C36 63.375 38.8125 68.8125 42.5625 74.8125C44.25 77.25 45.75 79.875 46.6875 82.6875C47.4375 84.9375 47.8125 87.1875 47.8125 89.4375C47.8125 99.1875 44.25 108.938 37.125 115.688ZM18 117.562L16.125 119.25C18.9375 112.875 20.0625 106.125 18.9375 99.1875C18.1875 94.5 16.6875 90.1875 14.4375 86.0625L9.375 78.1875C8.25 76.125 6.9375 74.25 5.8125 72C3.1875 66.75 3.1875 61.3125 4.5 55.6875L6.5625 47.25C8.25 40.5 8.4375 33.5625 5.0625 27.375L2.4375 22.5C1.5 20.625 0.75 18.5625 0.75 16.125C1.5 18.5625 2.8125 20.8125 4.5 22.6875L9.375 28.5C14.0625 33.9375 15.9375 41.4375 15.9375 48.75L15.5625 56.8125C15.375 61.875 16.125 66.5625 18.375 71.0625L23.25 79.875C27.75 87.5625 29.8125 96.9375 26.25 105.375C24.9375 108.938 22.875 112.125 20.4375 115.125C19.6875 116.062 18.9375 116.812 18 117.562Z" />
    </g>
  </svg>
);
